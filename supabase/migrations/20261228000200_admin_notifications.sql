begin;

create table public.admin_notification_settings (
  only_row boolean primary key default true check (only_row),
  recipients text[] not null default '{}' check (cardinality(recipients)<=5),
  enabled boolean not null default false,
  kinds text[] not null default '{new_order,late_order,order_issue,low_stock}'
    check (kinds <@ '{new_order,late_order,order_issue,low_stock}'::text[]),
  -- Diisi oleh jadwal email, supaya admin tahu apakah pengirimnya benar-benar berjalan.
  last_checked_at timestamptz, last_error text check (length(last_error)<=300),
  updated_at timestamptz not null default now(),
  check (not enabled or cardinality(recipients)>0)
);
insert into public.admin_notification_settings default values;

create table public.admin_notifications (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('new_order','late_order','order_issue','low_stock','test')),
  dedupe_key text not null,
  order_id uuid references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete cascade,
  title text not null, body text not null, link text not null check (link like '/%'),
  created_at timestamptz not null default now(), read_at timestamptz,
  -- Terisi ketika keadaannya sudah berlalu, misalnya pesanan diproses atau stok ditambah.
  resolved_at timestamptz,
  email_status text not null default 'pending' check (email_status in ('pending','sending','sent','failed','skipped')),
  email_batch uuid, email_recipients text[], email_attempts integer not null default 0,
  email_due_at timestamptz not null default now(), email_sent_at timestamptz
);
-- Satu keadaan hanya punya satu notifikasi aktif. Jika terulang setelah selesai, notifikasi baru dibuat.
create unique index admin_notifications_active on public.admin_notifications(dedupe_key) where resolved_at is null;
create index admin_notifications_recent on public.admin_notifications(created_at desc,id desc);
create index admin_notifications_email on public.admin_notifications(email_due_at,id) where email_status in ('pending','sending');
create index admin_notifications_order on public.admin_notifications(order_id);
create index admin_notifications_product on public.admin_notifications(product_id);

alter table public.admin_notification_settings enable row level security;
alter table public.admin_notifications enable row level security;
revoke all on public.admin_notification_settings,public.admin_notifications from public,anon,authenticated,service_role;
grant select on public.admin_notification_settings,public.admin_notifications to authenticated;
create policy admin_notification_settings_read on public.admin_notification_settings for select to authenticated using ((select public.is_admin()));
create policy admin_notifications_read on public.admin_notifications for select to authenticated using ((select public.is_admin()));
create trigger admin_audit after update of recipients,enabled,kinds on public.admin_notification_settings
  for each row execute function public.record_admin_change('recipients');

-- Rekam pembayaran saat statusnya berubah agar pesanan yang langsung diproses tetap masuk antrean.
create function public.queue_paid_order_notification() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare pairs bigint;
begin
  select coalesce(sum(i.quantity),0) into pairs from public.order_items i where i.order_id=new.id;
  insert into public.admin_notifications(kind,dedupe_key,order_id,title,body,link)
  values ('new_order','new_order:' || new.id,new.id,
    case when new.is_simulation then '[Simulasi] ' else '' end || 'Pesanan baru #' || upper(left(new.id::text,8)),
    pairs || ' pasang, total Rp ' || replace(to_char(new.total_amount,'FM999,999,999,999,990'),',','.')
      || '. Sudah dibayar dan siap diproses.','/orders')
  on conflict (dedupe_key) where resolved_at is null do nothing;
  return null;
end $$;
revoke all on function public.queue_paid_order_notification() from public,anon,authenticated,service_role;
create trigger order_paid_notification after update of payment_status,fulfillment_status on public.orders
  for each row when (new.payment_status='paid' and new.fulfillment_status='ready'
    and (old.payment_status is distinct from new.payment_status or old.fulfillment_status is distinct from new.fulfillment_status))
  execute function public.queue_paid_order_notification();

-- Mencocokkan notifikasi dengan keadaan toko saat ini. Aman dijalankan berulang kali.
-- Isi notifikasi tidak memuat nama, telepon, atau alamat pelanggan karena akan dikirim lewat email.
create function public.sync_admin_notifications() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if not pg_try_advisory_xact_lock(hashtextextended('admin_notifications',0)) then return; end if;

  create temporary table if not exists current_admin_conditions (
    kind text, dedupe_key text, order_id uuid, product_id uuid, title text, body text, link text
  ) on commit drop;
  truncate pg_temp.current_admin_conditions;

  insert into pg_temp.current_admin_conditions
  with open_orders as (
    select o.*, case when o.is_simulation then '[Simulasi] ' else '' end as prefix, '#' || upper(left(o.id::text,8)) as code,
      'Rp ' || replace(to_char(o.total_amount,'FM999,999,999,999,990'),',','.') as total,
      (select coalesce(sum(i.quantity),0) from public.order_items i where i.order_id=o.id) as pairs,
      coalesce(o.paid_at,o.cod_verified_at,o.created_at) as waiting_since
    from public.orders o where o.fulfillment_status in
      ('ready','processing','pending_cod_review','manual_review','delivery_issue','return_pending')
      or o.payment_status in ('refund_pending','review')
  )
  select 'new_order','new_order:' || id,id,null::uuid,prefix || 'Pesanan baru ' || code,
    pairs || ' pasang, total ' || total || '. ' || case fulfillment_status
      when 'pending_cod_review' then 'Menunggu persetujuan COD.' else 'Sudah dibayar dan siap diproses.' end,'/orders?tab=new'
  from open_orders where fulfillment_status='pending_cod_review' or (fulfillment_status='ready' and payment_status='paid')
  union all
  select 'late_order','late_order:' || id,id,null,prefix || 'Pesanan ' || code || ' menunggu lebih dari 24 jam',
    pairs || ' pasang, total ' || total || '. ' || case fulfillment_status
      when 'processing' then 'Sudah diproses tetapi belum dikirim.' else 'Belum mulai diproses.' end,
    case fulfillment_status when 'processing' then '/orders?tab=processing' else '/orders?tab=new' end
  from open_orders where fulfillment_status in ('ready','processing') and payment_status='paid'
    and waiting_since<=now()-interval '24 hours'
  union all
  select 'order_issue','order_issue:' || id || ':' || fulfillment_status || ':' || payment_status,id,null,
    prefix || 'Pesanan ' || code || ' perlu diperiksa',
    case when fulfillment_status='delivery_issue' then 'Pengiriman ditandai bermasalah.'
      when fulfillment_status='return_pending' then 'Paket kembali dan menunggu pemeriksaan.'
      when payment_status='refund_pending' then 'Ada pengembalian dana yang perlu ditindaklanjuti.'
      else 'Pembayaran masuk setelah pesanan dibatalkan. Periksa stok sebelum melanjutkan.' end || ' Total ' || total || '.','/orders?tab=issues'
  from open_orders where fulfillment_status in ('manual_review','delivery_issue','return_pending')
    or payment_status in ('refund_pending','review');

  -- Memakai stok fisik, bukan stok tersedia, agar reservasi sementara tidak menimbulkan email berulang.
  insert into pg_temp.current_admin_conditions
  with stock as (
    select p.id,p.name,coalesce(nullif(p.min_stock,0),5) as threshold,
      case when p.stock_mode='aggregate' then p.stock::bigint else coalesce(sum(s.stock),0) end as units,
      string_agg(s.size,', ' order by s.size) filter (where s.stock=0) as empty_sizes
    from public.products p left join public.product_size_stocks s on s.product_id=p.id and p.stock_mode='per_size'
    where p.status='active' group by p.id
  )
  select 'low_stock','low_stock:' || id || case when units=0 then ':out' else ':low' end,null::uuid,id,
    case when units=0 then 'Stok habis: ' else 'Stok menipis: ' end || name,
    case when units=0 then 'Tidak ada pasang tersisa. Tambah stok atau arsipkan produknya.'
      else 'Tersisa ' || units || ' pasang (batas ' || threshold || ').' end,'/products'
  from stock where units<=threshold
  union all
  select 'low_stock','low_stock:' || id || ':sizes:' || empty_sizes,null,id,'Ukuran habis: ' || name,
    'Ukuran ' || empty_sizes || ' tidak bisa dibeli. Ukuran lain masih tersedia.','/products'
  from stock where units>threshold and empty_sizes is not null;

  update public.admin_notifications n set resolved_at=now(),
    email_status=case when n.email_status='pending' and n.kind<>'new_order' then 'skipped' else n.email_status end
  where n.resolved_at is null and n.kind<>'test'
    and not exists (select from pg_temp.current_admin_conditions c where c.dedupe_key=n.dedupe_key);

  insert into public.admin_notifications(kind,dedupe_key,order_id,product_id,title,body,link)
  select kind,dedupe_key,order_id,product_id,title,body,link from pg_temp.current_admin_conditions
  on conflict (dedupe_key) where resolved_at is null do nothing;
end $$;

create function public.refresh_admin_notifications() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  perform public.release_expired_orders();
  perform public.sync_admin_notifications();
end $$;

create function public.mark_admin_notifications_read(targets bigint[] default null) returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  update public.admin_notifications set read_at=now() where read_at is null and (targets is null or id=any(targets));
end $$;

create function public.save_admin_notification_settings(new_recipients text[], new_enabled boolean, new_kinds text[]) returns void
language plpgsql volatile security definer set search_path='' as $$
declare cleaned text[];
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  select coalesce(array_agg(distinct lower(trim(r)) order by lower(trim(r))),'{}') into cleaned
    from unnest(new_recipients) r where trim(r)<>'';
  if exists (select from unnest(cleaned) r where length(r)>254 or r !~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$') then
    raise exception 'Alamat email tidak valid' using errcode='22023';
  end if;
  if cardinality(cleaned)>5 then raise exception 'Maksimal 5 alamat email' using errcode='22023'; end if;
  if new_enabled and cardinality(cleaned)=0 then raise exception 'Isi alamat email terlebih dahulu' using errcode='22023'; end if;
  update public.admin_notification_settings set recipients=cleaned,enabled=coalesce(new_enabled,false),
    kinds=coalesce(new_kinds,'{}'),updated_at=now();
end $$;

create function public.request_test_notification() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if (select cardinality(recipients) from public.admin_notification_settings)=0 then
    raise exception 'Isi alamat email terlebih dahulu' using errcode='22023';
  end if;
  insert into public.admin_notifications(kind,dedupe_key,title,body,link,read_at)
  values ('test','test','Email percobaan','Pengiriman notifikasi Ballqish sudah berfungsi.','/notifications',now())
  on conflict (dedupe_key) where resolved_at is null do nothing;
end $$;

create function public.admin_notification_email_due() returns boolean
language sql stable security definer set search_path='' as $$
  select exists (select from public.admin_notifications n cross join public.admin_notification_settings s
    where cardinality(s.recipients)>0 and (n.kind='test' or (s.enabled and n.kind=any(s.kinds)))
      and n.email_due_at<=now() and n.email_status in ('pending','sending'))
$$;

-- Mengambil satu kelompok untuk dijadikan satu email. Kelompok yang terputus di tengah jalan diambil lagi
-- dengan nomor yang sama, sehingga penyedia email dapat menolak kiriman ganda.
create function public.claim_admin_notification_email() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare settings public.admin_notification_settings%rowtype; batch uuid;
begin
  select * into strict settings from public.admin_notification_settings for update;
  -- Jangan ulangi pengiriman yang penerimanya sudah diganti atau jenisnya dinonaktifkan.
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now()
    and exists (select from public.admin_notifications b where b.email_batch=n.email_batch and b.email_status='sending'
      and (b.email_recipients is distinct from settings.recipients
        or (b.kind<>'test' and not (settings.enabled and b.kind=any(settings.kinds)))));
  if cardinality(settings.recipients)=0 then return null; end if;
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now() and n.email_attempts>=6;
  if found then
    update public.admin_notification_settings set last_error='Status pengiriman belum terkonfirmasi setelah enam percobaan.';
  end if;
  select n.email_batch into batch from public.admin_notifications n
    where n.email_status='sending' and n.email_due_at<=now() order by n.email_due_at,n.id limit 1;
  if batch is null then
    batch := gen_random_uuid();
    update public.admin_notifications set email_status='sending',email_batch=batch,email_recipients=settings.recipients where id in (
      select n.id from public.admin_notifications n where n.email_status='pending' and n.email_due_at<=now()
        and (n.kind='test' or (settings.enabled and n.kind=any(settings.kinds)))
      order by n.id limit 50 for update);
    if not found then return null; end if;
  end if;
  update public.admin_notifications set email_attempts=email_attempts+1,email_due_at=now()+interval '10 minutes'
    where email_batch=batch and email_status='sending';
  return jsonb_build_object('batch',batch,'recipients',to_jsonb(settings.recipients),'items',(
    select jsonb_agg(jsonb_build_object('kind',n.kind,'title',n.title,'body',n.body,'link',n.link) order by n.id)
    from public.admin_notifications n where n.email_batch=batch and n.email_status='sending'));
end $$;

create function public.finish_admin_notification_email(batch uuid, failure text default null, can_retry boolean default true)
returns void language plpgsql volatile security definer set search_path='' as $$
begin
  update public.admin_notifications n set
    email_status=case when failure is null then 'sent' when can_retry and n.email_attempts<6 then 'pending' else 'failed' end,
    email_sent_at=case when failure is null then now() end,
    email_batch=case when failure is null then n.email_batch end,
    email_recipients=null,
    email_due_at=now()+make_interval(mins=>least(60,5*(2^n.email_attempts)::integer)),
    resolved_at=case when n.kind='test' and (failure is null or not can_retry or n.email_attempts>=6) then now() else n.resolved_at end
  where n.email_batch=batch and n.email_status='sending';
  update public.admin_notification_settings set last_error=left(failure,300);
end $$;

revoke all on function public.sync_admin_notifications(),public.refresh_admin_notifications(),
  public.mark_admin_notifications_read(bigint[]),public.save_admin_notification_settings(text[],boolean,text[]),
  public.request_test_notification(),public.admin_notification_email_due(),public.claim_admin_notification_email(),
  public.finish_admin_notification_email(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.refresh_admin_notifications(),public.mark_admin_notifications_read(bigint[]),
  public.save_admin_notification_settings(text[],boolean,text[]),public.request_test_notification() to authenticated;
grant execute on function public.sync_admin_notifications(),public.admin_notification_email_due(),
  public.claim_admin_notification_email(),public.finish_admin_notification_email(uuid,text,boolean) to service_role;

commit;
