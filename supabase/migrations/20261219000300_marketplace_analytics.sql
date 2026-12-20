-- Ported from Ballqish Foundation for a fresh local schema.
-- Proposal manual untuk Supabase SQL Editor. Jalankan satu file penuh per langkah.
-- 1. Pastikan baseline website dan admin sudah tersedia (lihat sql/README.md).
--    Jika kolom orders.payment_status atau order_items.sku belum ada,
--    tinjau dan terapkan admin-data-phase1.sql sebelum melanjutkan.
-- 2. Terapkan marketplace-phase1.sql pada proyek Supabase yang sama.
-- 3. Setelah fase 1 berhasil, jalankan file ini.
-- Fase ini membuat fungsi analitik yang membaca data website dan marketplace.
begin;

do $$
begin
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'Fungsi public.is_admin() belum tersedia.'
      using hint = 'Siapkan akses admin lewat admin-products-setup.sql sebelum menjalankan migrasi marketplace.';
  end if;

  if to_regclass('public.marketplace_import_batches') is null
    or to_regclass('public.marketplace_orders') is null
    or to_regclass('public.marketplace_order_items') is null
    or to_regprocedure('public.import_marketplace_chunk(uuid,jsonb,boolean)') is null then
    raise exception 'Marketplace fase 1 belum lengkap pada database ini.'
      using hint = 'Jalankan seluruh marketplace-phase1.sql sampai berhasil di proyek Supabase yang sama, lalu ulangi fase 2.';
  end if;

  if to_regclass('public.orders') is null or to_regclass('public.order_items') is null then
    raise exception 'Tabel website public.orders atau public.order_items belum tersedia.'
      using hint = 'Pastikan proyek Supabase yang dipilih adalah proyek Ballqish dan baseline pesanan website sudah tersedia.';
  end if;

  if not exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = to_regclass('public.orders') and attname = 'payment_status' and not attisdropped
  ) or not exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = to_regclass('public.order_items') and attname = 'sku' and not attisdropped
  ) then
    raise exception 'Kolom orders.payment_status atau order_items.sku belum tersedia.'
      using hint = 'Tinjau dan jalankan admin-data-phase1.sql sebelum mengulang migrasi analitik.';
  end if;
end;
$$;

alter table public.marketplace_import_batches drop constraint if exists marketplace_import_batches_channel_check;
alter table public.marketplace_import_batches add constraint marketplace_import_batches_channel_check
  check (channel in ('shopee', 'tokopedia', 'tiktokshop', 'lazada', 'other'));

alter table public.marketplace_orders
  add column if not exists payment_total numeric(14,2)
    check (payment_total >= 0 and payment_total <> 'NaN'::numeric),
  add column if not exists return_status text check (char_length(return_status) <= 1000);
alter table public.marketplace_order_items
  add column if not exists returned_quantity integer check (returned_quantity between 0 and quantity);

-- Kontrak v1 tetap tersedia untuk admin lama. Kolom opsional v2 tidak diisi
-- ulang dari order_total karena kolom lama juga dapat berisi subtotal fallback.
create or replace function public.import_marketplace_chunk_v2(
  p_batch_id uuid, p_orders jsonb, p_finish boolean
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_batch public.marketplace_import_batches%rowtype;
  v_order jsonb;
  v_order_id uuid;
  v_item_count integer;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Akses admin diperlukan' using errcode = '42501';
  end if;

  if jsonb_typeof(p_orders) is distinct from 'array' or p_finish is null then
    raise exception 'Format impor tidak valid';
  end if;
  if jsonb_array_length(p_orders) not between 1 and 200 or pg_column_size(p_orders) > 10485760 then
    raise exception 'Ukuran bagian impor tidak valid';
  end if;

  select * into v_batch from public.marketplace_import_batches where id = p_batch_id for update;
  if not found or v_batch.status <> 'processing' or v_batch.imported_by <> auth.uid() then
    raise exception 'Batch tidak dapat dilanjutkan';
  end if;

  for v_order in select value from jsonb_array_elements(p_orders)
  loop
    if jsonb_typeof(v_order->'items') is distinct from 'array' then
      raise exception 'Format item tidak valid';
    end if;
    v_item_count := jsonb_array_length(v_order->'items');
    if v_item_count = 0 or v_batch.items_inserted + v_batch.rows_skipped + v_item_count > v_batch.row_count then
      raise exception 'Jumlah baris impor tidak valid';
    end if;

    insert into public.marketplace_orders (
      batch_id, channel, external_order_id, external_order_status, order_date,
      payment_method, shipping_courier, order_total, payment_total, return_status, row_hash, imported_by
    ) values (
      p_batch_id, v_batch.channel, v_order->>'external_order_id', v_order->>'external_order_status',
      (v_order->>'order_date')::timestamptz, v_order->>'payment_method',
      v_order->>'shipping_courier', (v_order->>'order_total')::numeric,
      (v_order->>'payment_total')::numeric, v_order->>'return_status', v_order->>'row_hash', auth.uid()
    ) on conflict (channel, external_order_id) do nothing returning id into v_order_id;

    if v_order_id is null then
      if exists (
        select 1 from public.marketplace_orders o
        join public.marketplace_import_batches b on b.id = o.batch_id
        where o.channel = v_batch.channel and o.external_order_id = v_order->>'external_order_id'
          and b.status = 'failed'
      ) then
        raise exception 'Hapus batch gagal sebelum mengimpor ulang pesanan';
      end if;
      v_batch.rows_skipped := v_batch.rows_skipped + v_item_count;
      continue;
    end if;

    insert into public.marketplace_order_items (
      marketplace_order_id, product_name, sku, variation, quantity, returned_quantity, unit_price, line_total, row_hash
    )
    select v_order_id, i.product_name, i.sku, i.variation, i.quantity, i.returned_quantity, i.unit_price, i.line_total, i.row_hash
    from jsonb_to_recordset(v_order->'items') as i(
      product_name text, sku text, variation text, quantity integer, returned_quantity integer, unit_price numeric,
      line_total numeric, row_hash text
    );
    v_batch.orders_inserted := v_batch.orders_inserted + 1;
    v_batch.items_inserted := v_batch.items_inserted + v_item_count;
  end loop;

  if p_finish and v_batch.items_inserted + v_batch.rows_skipped <> v_batch.row_count then
    raise exception 'Jumlah baris batch belum lengkap';
  end if;

  update public.marketplace_import_batches set
    orders_inserted = v_batch.orders_inserted, items_inserted = v_batch.items_inserted,
    rows_skipped = v_batch.rows_skipped, status = case when p_finish then 'completed' else 'processing' end,
    completed_at = case when p_finish then now() end
  where id = p_batch_id;

  return jsonb_build_object('orders_inserted', v_batch.orders_inserted,
    'items_inserted', v_batch.items_inserted, 'rows_skipped', v_batch.rows_skipped);
end;
$$;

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
  select 'website', (min(o.created_at) at time zone 'Asia/Jakarta')::date,
    (max(o.created_at) at time zone 'Asia/Jakarta')::date
  from public.orders o
  where (select public.is_admin())
  having count(o.created_at) > 0;
$$;

create or replace function public.analytics_sales_report(
  p_channels text[], p_from date, p_to date, p_bucket text default 'day'
)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_from timestamptz;
  v_until timestamptz;
  v_report jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Akses admin diperlukan' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_channels), 0) not between 1 and 6
    or p_from is null or p_to is null or p_to < p_from or p_to - p_from > 730
    or p_bucket is null or p_bucket not in ('day', 'week', 'month') then
    raise exception 'Filter analitik tidak valid';
  end if;
  v_from := p_from::timestamp at time zone 'Asia/Jakarta';
  v_until := (p_to + 1)::timestamp at time zone 'Asia/Jakarta';

  with selected as (
    select o.id, o.channel, o.order_date as created_at, o.payment_total,
      lower(trim(coalesce(o.external_order_status, ''))) as status,
      lower(trim(coalesce(o.return_status, ''))) as return_status
    from public.marketplace_orders o join public.marketplace_import_batches b on b.id = o.batch_id
    where b.status = 'completed' and o.channel = any(p_channels)
      and o.order_date >= v_from and o.order_date < v_until
    union all
    select o.id, 'website', o.created_at, case when o.payment_status = 'paid' then o.total_amount end,
      lower(trim(coalesce(o.status, ''))), ''
    from public.orders o
    where 'website' = any(p_channels) and o.created_at >= v_from and o.created_at < v_until
      and (o.fulfillment_status <> 'completed' or o.payment_status = 'paid')
  ), orders as (
    select s.*, date_trunc(p_bucket, s.created_at at time zone 'Asia/Jakarta')::date as bucket,
      case
        when s.status ~ '(batal|cancel)' then 'cancelled'
        when s.status ~ '(refund|retur|dikembalikan|pengembalian)'
          or s.return_status in ('refund selesai', 'pengembalian dana selesai', 'dikembalikan', 'refunded', 'returned')
          then 'returned'
        when s.status in ('selesai', 'pesanan selesai', 'completed', 'complete', 'order completed',
                          'delivered', 'diterima', 'pesanan diterima', 'diterima pembeli', 'berhasil', 'order complete')
          then 'completed'
        else 'other'
      end as category
    from selected s
  ), lines as (
    select o.id, o.channel, o.bucket, i.product_name, i.sku, i.variation,
      i.quantity, coalesce(i.returned_quantity, 0) as returned, i.line_total as sales
    from orders o join public.marketplace_order_items i on i.marketplace_order_id = o.id
    where o.channel <> 'website' and o.category = 'completed'
    union all
    select o.id, o.channel, o.bucket, i.product_name, i.sku, i.size,
      i.quantity, 0, i.price * i.quantity
    from orders o join public.order_items i on i.order_id = o.id
    where o.channel = 'website' and o.category = 'completed'
  ), order_lines as (
    select channel, id, sum(sales) as sales, sum(quantity) as units, sum(returned) as returned
    from lines group by channel, id
  ), facts as (
    select o.*, coalesce(l.sales, 0) as sales, coalesce(l.units, 0) as units,
      coalesce(l.returned, 0) as returned
    from orders o left join order_lines l on l.channel = o.channel and l.id = o.id
  ), totals as (
    select
      coalesce(sum(sales), 0) as sales, coalesce(sum(units), 0) as units,
      coalesce(sum(returned), 0) as returned_units,
      count(*) filter (where category = 'completed') as completed,
      count(*) filter (where category = 'cancelled') as cancelled,
      count(*) filter (where category = 'returned') as returned,
      count(*) filter (where category = 'other') as other,
      sum(payment_total) filter (where category = 'completed') as payments,
      count(payment_total) filter (where category = 'completed') as payment_orders
    from facts
  ), trend as (
    select bucket, sum(sales) as sales, sum(units) as units,
      count(*) filter (where category = 'completed') as completed
    from facts group by bucket
  ), channels as (
    select channel, sum(sales) as sales, sum(units) as units,
      count(*) filter (where category = 'completed') as completed
    from facts group by channel
  ), products as (
    select channel, coalesce(min(nullif(trim(product_name), '')), 'Produk tanpa nama') as product,
      min(sku) as sku, min(variation) as variation, sum(sales) as sales, sum(quantity) as units
    from lines
    group by channel, case when nullif(trim(sku), '') is not null then jsonb_build_array('sku', trim(sku))
      else jsonb_build_array('product', lower(trim(coalesce(product_name, ''))), lower(trim(coalesce(variation, '')))) end
  ), ranked as (
    select products.*,
      row_number() over (order by sales desc, units desc, channel, product, sku nulls last, variation nulls last) as sales_rank,
      row_number() over (order by units desc, sales desc, channel, product, sku nulls last, variation nulls last) as units_rank
    from products
  )
  select jsonb_build_object(
    'totals', (select to_jsonb(t) from totals t),
    'trend', coalesce((select jsonb_agg(t order by bucket) from trend t), '[]'::jsonb),
    'channels', coalesce((select jsonb_agg(c order by sales desc, channel) from channels c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(r) - 'sales_rank' - 'units_rank' order by sales_rank)
      from ranked r where sales_rank <= 50 or units_rank <= 50), '[]'::jsonb)
  ) into v_report;
  return v_report;
end;
$$;

revoke all on function public.import_marketplace_chunk_v2(uuid, jsonb, boolean),
  public.analytics_sales_coverage(), public.analytics_sales_report(text[], date, date, text)
  from public, anon, authenticated;
grant execute on function public.import_marketplace_chunk_v2(uuid, jsonb, boolean),
  public.analytics_sales_coverage(), public.analytics_sales_report(text[], date, date, text)
  to authenticated;

commit;

-- Verifikasi manual: periksa grant RPC dan panggil dari sesi admin di staging.
-- select to_regclass('public.marketplace_import_batches') as batches,
--        to_regclass('public.marketplace_orders') as marketplace_orders,
--        to_regclass('public.marketplace_order_items') as marketplace_items,
--        to_regprocedure('public.analytics_sales_report(text[],date,date,text)') as analytics_report;
-- select has_function_privilege('anon','public.analytics_sales_report(text[],date,date,text)','execute');
