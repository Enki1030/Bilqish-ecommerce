begin;

-- 1. Admin yang sudah memasang verifikasi dua langkah wajib memakainya di setiap sesi.
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.users u join public.admin_emails a on a.email=lower(u.email)
    where u.id=auth.uid() and u.email_confirmed_at is not null
      and (coalesce(auth.jwt()->>'aal','aal1')='aal2' or not exists (
        select 1 from auth.mfa_factors f where f.user_id=u.id and f.status='verified'))
  )
$$;

-- 2. Jejak perubahan yang dilakukan admin. Browser hanya bisa membaca, tidak bisa menulis atau menghapus.
create table public.admin_audit_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid, actor_email text,
  action text not null check (action in ('insert','update','delete')),
  entity text not null, entity_id text, label text,
  changes jsonb not null default '{}'
);
create index admin_audit_log_recent on public.admin_audit_log(created_at desc,id desc);
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from public,anon,authenticated,service_role;
grant select on public.admin_audit_log to authenticated;
create policy admin_audit_log_read on public.admin_audit_log for select to authenticated using ((select public.is_admin()));

-- Argumen trigger adalah kolom yang nilainya tidak disalin: teks panjang dan data pribadi pelanggan.
create function public.record_admin_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  before_row jsonb := case when tg_op<>'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  after_row jsonb := case when tg_op<>'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  current_row jsonb := case when tg_op='DELETE' then before_row else after_row end;
  diff jsonb;
begin
  if tg_table_name<>'admin_emails' and not public.is_admin() then return null; end if;
  select coalesce(jsonb_object_agg(k.key, case when k.key=any(tg_argv) then '"diubah"'::jsonb
      else jsonb_build_object('dari',before_row->k.key,'menjadi',after_row->k.key) end),'{}')
    into diff from jsonb_object_keys(before_row || after_row) as k(key)
    where k.key not in ('updated_at','stock_revision') and before_row->k.key is distinct from after_row->k.key;
  if tg_op='UPDATE' and diff='{}'::jsonb then return null; end if;
  insert into public.admin_audit_log(actor_id,actor_email,action,entity,entity_id,label,changes)
  values (auth.uid(),(select u.email from auth.users u where u.id=auth.uid()),lower(tg_op),tg_table_name,
    coalesce(current_row->>'id',current_row->>'product_id',current_row->>'email'),
    coalesce(current_row->>'name',current_row->>'title',current_row->>'size',current_row->>'email'),
    case when tg_op='UPDATE' then diff else '{}'::jsonb end);
  return null;
end $$;
revoke all on function public.record_admin_change() from public,anon,authenticated;

create trigger admin_audit after insert or update or delete on public.products
  for each row execute function public.record_admin_change('description','gallery_urls');
create trigger admin_audit after insert or update or delete on public.product_size_stocks
  for each row execute function public.record_admin_change();
create trigger admin_audit after insert or update or delete on public.sole_options
  for each row execute function public.record_admin_change();
create trigger admin_audit after insert or update or delete on public.articles
  for each row execute function public.record_admin_change('content');
create trigger admin_audit after update or delete on public.orders
  for each row execute function public.record_admin_change('customer_name','customer_phone','customer_address','customer_email','notes');
create trigger admin_audit after insert or update or delete on public.admin_emails
  for each row execute function public.record_admin_change();

-- 3. Pesanan yang dibayar lewat Midtrans Sandbox bukan penjualan.
alter table public.orders add column is_simulation boolean not null default false;
grant select(is_simulation) on public.orders to authenticated;
update public.orders o set is_simulation=true
  where exists (select from public.payment_attempts p where p.order_id=o.id and p.environment='sandbox');
create function public.mark_simulated_order() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.orders set is_simulation=(new.environment='sandbox')
    where id=new.order_id and is_simulation is distinct from (new.environment='sandbox');
  return null;
end $$;
revoke all on function public.mark_simulated_order() from public,anon,authenticated;
create trigger payment_attempts_simulation after insert or update of environment on public.payment_attempts
  for each row execute function public.mark_simulated_order();

create or replace view public.product_sales_stats with (security_barrier=true) as
  select p.id as product_id, coalesce(sum(i.quantity) filter (where o.fulfillment_status='completed'
    and o.payment_status='paid' and not o.is_simulation),0)::bigint as total_sold
  from public.products p left join public.order_items i on i.product_id=p.id
  left join public.orders o on o.id=i.order_id where p.status='active' group by p.id;

create or replace function public.analytics_sales_coverage()
returns table (channel text, first_day date, last_day date)
language sql stable security invoker set search_path = ''
as $$
  select o.channel, (min(o.order_date) at time zone 'Asia/Jakarta')::date,
    (max(o.order_date) at time zone 'Asia/Jakarta')::date
  from public.marketplace_orders o join public.marketplace_import_batches b on b.id = o.batch_id
  where b.status = 'completed' and (select public.is_admin())
  group by o.channel
  union all
  select 'website', (min(coalesce(o.completed_at,o.created_at)) at time zone 'Asia/Jakarta')::date,
    (max(coalesce(o.completed_at,o.created_at)) at time zone 'Asia/Jakarta')::date
  from public.orders o
  where (select public.is_admin()) and not o.is_simulation
  having count(o.created_at) > 0;
$$;

create or replace function public.dashboard_sales_coverage()
returns table (channel text, first_day date, last_day date)
language sql stable security invoker set search_path = ''
as $$
  select o.channel, (min(coalesce(b.completed_at,b.created_at)) at time zone 'Asia/Jakarta')::date,
    (max(coalesce(b.completed_at,b.created_at)) at time zone 'Asia/Jakarta')::date
  from public.marketplace_orders o join public.marketplace_import_batches b on b.id = o.batch_id
  where b.status = 'completed' and (select public.is_admin())
  group by o.channel
  union all
  select 'website', (min(coalesce(o.completed_at,o.created_at)) at time zone 'Asia/Jakarta')::date,
    (max(coalesce(o.completed_at,o.created_at)) at time zone 'Asia/Jakarta')::date
  from public.orders o
  where (select public.is_admin()) and not o.is_simulation
  having count(o.created_at) > 0;
$$;

-- Kedua laporan identik dengan migrasi 1500 dan 1600, hanya sumber pesanan website yang disaring.
do $$
declare report regprocedure; definition text; source constant text := 'from public.orders o';
begin
  foreach report in array array['public.analytics_sales_report(text[],date,date,text)'::regprocedure,
    'public.dashboard_sales_report(text[],date,date,text)'::regprocedure]
  loop
    definition := pg_get_functiondef(report);
    if (length(definition)-length(replace(definition,source,'')))/length(source) <> 1 then
      raise exception 'Definisi % berbeda dari yang diharapkan', report;
    end if;
    execute replace(definition,source,'from (select * from public.orders where not is_simulation) o');
  end loop;
end $$;

create or replace function public.list_admin_orders(page_offset integer default 0, page_limit integer default 100)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if page_offset is null or page_offset<0 or page_limit is null or page_limit not between 1 and 100 then
    raise exception 'Invalid order page';
  end if;
  return query
    select jsonb_build_object(
      'id',o.id,'status',o.status,'payment_status',o.payment_status,'payment_method',o.payment_method,
      'fulfillment_status',o.fulfillment_status,'allocation_state',o.allocation_state,
      'tracking_number',o.tracking_number,'created_at',o.created_at,'customer_name',o.customer_name,
      'customer_email',o.customer_email,'customer_phone',o.customer_phone,'customer_address',o.customer_address,
      'notes',o.notes,'total_amount',o.total_amount,'subtotal',o.subtotal,'shipping_cost',o.shipping_cost,
      'is_simulation',o.is_simulation,
      'order_items',coalesce((select jsonb_agg(to_jsonb(i)-'unit_cost' order by i.id)
        from public.order_items i where i.order_id=o.id),'[]'::jsonb))
    from public.orders o order by o.created_at desc,o.id offset page_offset limit page_limit;
end $$;

-- 4. Pembeli yang membuka QRIS lalu pergi tidak boleh menahan stok selamanya. Jeda 15 menit memberi waktu
-- bagi notifikasi yang terlambat. Percobaan bayar dibiarkan terbuka: pembayaran susulan masuk manual_review.
create function public.order_hold_abandoned(target uuid) returns boolean
language sql stable set search_path='' as $$
  select exists (select from public.orders o where o.id=target and o.allocation_state='held' and (
    (o.fulfillment_status='pending_cod_review' and o.hold_expires_at<=now()) or
    (o.fulfillment_status='pending_payment' and (
      (o.hold_expires_at<=now() and not exists (select from public.payment_attempts p where p.order_id=o.id)) or
      (o.hold_expires_at<=now()-interval '15 minutes' and not exists (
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
  if not public.order_hold_abandoned(target) then return false; end if;
  update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled',
    cancel_reason='no_attempt_or_cod_review_expired',updated_at=now() where id=target;
  return true;
end $$;

create function public.release_expired_orders() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare target uuid; released integer := 0;
begin
  for target in select order_id from public.list_expired_unstarted_orders(100) loop
    if public.release_expired_unstarted_order(target) then released := released+1; end if;
  end loop;
  return released;
end $$;

-- Pesanan simulasi memotong stok seperti pesanan biasa agar alurnya bisa diperagakan sampai selesai di admin.
-- Setelah 24 jam stoknya dikembalikan, sehingga pengunjung yang mencoba checkout tidak menghabiskan katalog.
create function public.return_simulated_stock() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare target uuid; o public.orders%rowtype; returned integer := 0;
begin
  for target in select id from public.orders where is_simulation and allocation_state='committed'
    and stock_committed_at<=now()-interval '24 hours' order by stock_committed_at,id limit 100
  loop
    o := public.lock_order_for_stock(target);
    if o.is_simulation and o.allocation_state='committed' then
      perform public.update_physical_stock(target,1);
      update public.orders set allocation_state='restocked',stock_restocked_at=now(),updated_at=now() where id=target;
      returned := returned+1;
    end if;
  end loop;
  return returned;
end $$;
revoke all on function public.release_expired_orders(),public.return_simulated_stock() from public,anon,authenticated;
grant execute on function public.release_expired_orders(),public.return_simulated_stock() to service_role;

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
      or o.hold_expires_at<=now()-interval '15 minutes') then
    update public.orders set fulfillment_status='canceled',allocation_state='released',
      stock_released_at=now(),cancel_reason='admin_canceled_before_payment',updated_at=now() where id=target;
  else
    raise exception 'Invalid fulfillment transition';
  end if;
  return (select fulfillment_status from public.orders where id=target);
end $$;

-- 5. Batas isian pelanggan. NOT VALID: baris lama tidak diperiksa, baris baru dan perubahan wajib patuh.
alter table public.user_addresses add constraint user_addresses_text_limits check (
  length(label_name)<=40 and length(recipient_name)<=120 and length(recipient_phone)<=20 and length(full_address)<=1000
  and coalesce(length(province),0)<=100 and coalesce(length(city),0)<=100 and coalesce(length(district),0)<=100
  and coalesce(length(postal_code),0)<=10 and coalesce(length(benchmark_notes),0)<=300) not valid;
alter table public.cart_items add constraint cart_items_limits check (
  length(variant_key)<=400 and mode in ('retail','b2b') and length(size)<=40 and quantity<=1000
  and coalesce(length(stitching),0)<=120 and coalesce(length(outsole),0)<=120 and coalesce(length(insole),0)<=120) not valid;

create function public.limit_customer_rows() returns trigger
language plpgsql security definer set search_path='' as $$
declare total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || '/' || new.user_id::text,0));
  if tg_table_name='cart_items' then
    -- Upsert atas varian yang sudah ada tidak menambah baris.
    if exists (select from public.cart_items c where c.user_id=new.user_id and c.variant_key=new.variant_key) then return new; end if;
    select count(*) into total from public.cart_items c where c.user_id=new.user_id;
  else
    select count(*) into total from public.user_addresses a where a.user_id=new.user_id;
  end if;
  if total>=tg_argv[0]::integer then raise exception 'Batas jumlah data tercapai' using errcode='54000'; end if;
  return new;
end $$;
revoke all on function public.limit_customer_rows() from public,anon,authenticated;
create trigger cart_items_row_limit before insert on public.cart_items
  for each row execute function public.limit_customer_rows('100');
create trigger user_addresses_row_limit before insert on public.user_addresses
  for each row execute function public.limit_customer_rows('20');

-- 6. Hapus akun: riwayat pesanan tetap ada untuk pembukuan, tetapi tanpa data pribadi.
alter table public.orders alter column user_id drop not null,
  drop constraint orders_user_id_fkey,
  add constraint orders_user_id_fkey foreign key (user_id) references auth.users(id) on delete set null;
create function public.anonymize_detached_order() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.fulfillment_status not in ('completed','canceled','returned') or old.payment_status in ('refund_pending','review') then
    raise exception 'Pesanan masih berjalan' using errcode='55000';
  end if;
  new.customer_name:='Akun dihapus'; new.customer_phone:='-'; new.customer_address:='-';
  new.customer_email:=null; new.notes:=null; new.updated_at:=now();
  return new;
end $$;
revoke all on function public.anonymize_detached_order() from public,anon,authenticated;
create trigger orders_anonymize before update of user_id on public.orders
  for each row when (old.user_id is not null and new.user_id is null) execute function public.anonymize_detached_order();

create function public.delete_my_account() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'Masuk diperlukan' using errcode='42501'; end if;
  if exists (select from auth.users u join public.admin_emails a on a.email=lower(u.email) where u.id=auth.uid()) then
    raise exception 'Akun admin tidak bisa dihapus dari toko' using errcode='42501';
  end if;
  delete from auth.users where id=auth.uid();
end $$;
revoke all on function public.delete_my_account() from public,anon,authenticated;
grant execute on function public.delete_my_account() to authenticated;

commit;
