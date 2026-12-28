begin;

-- Pesanan yang tidak dibayar tidak boleh menahan stok selamanya. Batas waktunya:
--   belum membuka pembayaran           -> saat masa reservasi habis
--   membuka QRIS tanpa ada transaksi    -> 15 menit setelahnya, memberi waktu bagi notifikasi yang terlambat
--   transaksi tercatat tetapi tak lunas -> 60 menit setelahnya, jika notifikasi "expire" tidak pernah datang
-- Percobaan bayar dibiarkan terbuka. Pembayaran yang datang setelah stok dilepas masuk manual_review.
create function public.order_hold_abandoned(target uuid) returns boolean
language sql stable set search_path='' as $$
  select exists (select from public.orders o where o.id=target and o.allocation_state='held' and (
    (o.fulfillment_status='pending_cod_review' and o.hold_expires_at<=now()) or
    (o.fulfillment_status='pending_payment' and o.hold_expires_at<=now()
      and not exists (select from public.payment_attempts p where p.order_id=o.id and p.settled_at is not null)
      and (o.hold_expires_at<=now()-interval '60 minutes'
        or not exists (select from public.payment_attempts p where p.order_id=o.id)
        or (o.hold_expires_at<=now()-interval '15 minutes' and not exists (
          select from public.payment_attempts p where p.order_id=o.id and p.provider_transaction_id is not null))))))
$$;
revoke all on function public.order_hold_abandoned(uuid) from public,anon,authenticated;

create or replace function public.list_expired_unstarted_orders(batch_size integer default 5)
returns table(order_id uuid) language sql stable security definer set search_path='' as $$
  select o.id from public.orders o where o.allocation_state='held' and o.hold_expires_at<=now()
    and public.order_hold_abandoned(o.id)
  order by o.hold_expires_at,o.id limit greatest(0,least(coalesce(batch_size,0),100))
$$;

create or replace function public.release_expired_unstarted_order(target uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
  perform public.lock_order_for_stock(target);
  -- Diperiksa ulang setelah terkunci, karena pembayaran bisa masuk saat menunggu.
  if not public.order_hold_abandoned(target) then return false; end if;
  update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled',
    cancel_reason=case when exists (select from public.payment_attempts where order_id=target)
      then 'payment_not_completed' else 'no_attempt_or_cod_review_expired' end,
    updated_at=now() where id=target;
  return true;
end $$;

create or replace function public.release_expired_orders() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare targets uuid[]; target uuid; released integer := 0;
begin
  select array_agg(l.order_id) into targets from public.list_expired_unstarted_orders(100) l;
  if targets is null then return 0; end if;
  -- Kunci semua produk sekaligus dengan urutan yang sama seperti checkout agar tidak saling menunggu.
  perform public.lock_stock_products(array(
    select distinct i.product_id from public.order_items i where i.order_id=any(targets) and i.product_id is not null));
  foreach target in array targets loop
    if public.release_expired_unstarted_order(target) then released := released+1; end if;
  end loop;
  return released;
end $$;
revoke all on function public.release_expired_orders() from public,anon,authenticated;
grant execute on function public.release_expired_orders() to service_role;

-- Katalog langsung menganggap reservasi yang ditinggalkan sebagai stok tersedia, tanpa menunggu jadwal.
-- Checkout melepas reservasi itu sebelum membuat pesanan baru.
create function public.stock_reserved(product uuid, shoe_size text) returns bigint
language sql stable set search_path='' as $$
  select coalesce(sum(i.quantity),0) from public.order_items i join public.orders o on o.id=i.order_id
  where i.product_id=product and (shoe_size is null or i.size=shoe_size) and o.allocation_state='held'
    and not public.order_hold_abandoned(o.id)
$$;
revoke all on function public.stock_reserved(uuid,text) from public,anon,authenticated;

create or replace view public.catalog_size_availability with (security_barrier=true) as
  select p.id as product_id, a.size, greatest(0, a.physical - public.stock_reserved(p.id,a.hold_size)) as available
  from public.products p cross join lateral (
    select s as size, p.stock as physical, null::text as hold_size from unnest(p.sizes) s where p.stock_mode='aggregate'
    union all
    select s.size,s.stock,s.size from public.product_size_stocks s where s.product_id=p.id and p.stock_mode='per_size'
  ) a where p.status='active';

-- Admin dapat membatalkan pesanan yang ditinggalkan. Selain itu sama dengan migrasi 20261219001400.
create or replace function public.advance_admin_order(target uuid, operation text, tracking text default null,
  return_days integer default null)
returns text language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  o:=public.lock_order_for_stock(target);
  if operation='complete' and o.fulfillment_status='shipped' and o.payment_status='paid'
    and o.allocation_state='committed' and (return_days is null or return_days between 0 and 90) then
    update public.orders set fulfillment_status='completed',completed_at=now(),
      return_window_ends_at=case when return_days is not null then now()+make_interval(days=>return_days) end,updated_at=now() where id=target;
  elsif operation='report_issue' and o.fulfillment_status='shipped' and o.payment_status='paid'
    and o.allocation_state='committed' then
    update public.orders set fulfillment_status='delivery_issue',updated_at=now() where id=target;
  elsif operation='resume_delivery' and o.fulfillment_status='delivery_issue' and o.payment_status='paid'
    and o.allocation_state='committed' then
    update public.orders set fulfillment_status='shipped',updated_at=now() where id=target;
  elsif o.payment_method='cod' then
    return public.change_cod_order(target,operation,tracking);
  elsif operation='process' and o.fulfillment_status='ready' and o.payment_status='paid' then
    update public.orders set fulfillment_status='processing',updated_at=now() where id=target;
  elsif operation='dispatch' and o.fulfillment_status='processing' and o.payment_status='paid'
    and o.allocation_state='committed' and length(trim(tracking)) between 1 and 80 then
    update public.orders set fulfillment_status='shipped',shipped_at=now(),tracking_number=trim(tracking),
      updated_at=now() where id=target;
  elsif operation='cancel' and o.fulfillment_status='pending_payment' and o.allocation_state='held'
    and (not exists (select from public.payment_attempts where order_id=target)
      or public.order_hold_abandoned(target)) then
    update public.orders set fulfillment_status='canceled',allocation_state='released',
      stock_released_at=now(),cancel_reason='admin_canceled_before_payment',updated_at=now() where id=target;
  else
    raise exception 'Invalid fulfillment transition';
  end if;
  return (select fulfillment_status from public.orders where id=target);
end $$;

commit;
