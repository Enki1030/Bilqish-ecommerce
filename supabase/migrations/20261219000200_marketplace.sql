-- Ported from Ballqish Foundation for a fresh local schema.
-- Proposal manual. Jalankan setelah fase 3 hardening.
begin;

create table if not exists public.marketplace_import_batches (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('shopee', 'tokopedia', 'lazada', 'other')),
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_size_bytes integer not null check (file_size_bytes between 1 and 5242880),
  row_count integer not null check (row_count between 1 and 5000),
  orders_inserted integer not null default 0 check (orders_inserted >= 0),
  items_inserted integer not null default 0 check (items_inserted >= 0),
  rows_skipped integer not null default 0 check (rows_skipped >= 0),
  status text not null default 'processing' check (status in ('processing', 'completed', 'failed')),
  error_message text check (char_length(error_message) <= 255),
  imported_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (orders_inserted <= items_inserted and items_inserted + rows_skipped <= row_count),
  unique (id, channel)
);

-- Serialisasi impor lintas admin. Batch terputus dapat dihapus dari riwayat.
create unique index if not exists marketplace_one_processing
  on public.marketplace_import_batches (status) where status = 'processing';
create index if not exists marketplace_batch_history
  on public.marketplace_import_batches (created_at desc, id);

create table if not exists public.marketplace_orders (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  channel text not null,
  external_order_id text not null check (char_length(external_order_id) between 1 and 128),
  external_order_status text check (char_length(external_order_status) <= 1000),
  order_date timestamptz not null check (isfinite(order_date)),
  payment_method text check (char_length(payment_method) <= 1000),
  shipping_courier text check (char_length(shipping_courier) <= 1000),
  order_total numeric(14,2) not null check (order_total >= 0 and order_total <> 'NaN'::numeric),
  row_hash text not null check (row_hash ~ '^[0-9a-f]{64}$'),
  imported_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (batch_id, channel) references public.marketplace_import_batches(id, channel) on delete cascade,
  unique (channel, external_order_id)
);

create table if not exists public.marketplace_order_items (
  id uuid primary key default gen_random_uuid(),
  marketplace_order_id uuid not null references public.marketplace_orders(id) on delete cascade,
  product_name text not null check (char_length(product_name) between 1 and 1000),
  sku text check (char_length(sku) <= 1000),
  variation text check (char_length(variation) <= 1000),
  quantity integer not null check (quantity between 1 and 1000000),
  unit_price numeric(14,2) not null check (unit_price >= 0 and unit_price <> 'NaN'::numeric),
  line_total numeric(14,2) not null check (line_total >= 0 and line_total <> 'NaN'::numeric),
  row_hash text not null check (row_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  unique (marketplace_order_id, row_hash)
);

create index if not exists marketplace_orders_channel_date on public.marketplace_orders (channel, order_date);
create index if not exists marketplace_orders_date on public.marketplace_orders (order_date);
create index if not exists marketplace_orders_batch on public.marketplace_orders (batch_id);
create index if not exists marketplace_item_sku on public.marketplace_order_items using hash (sku);
create index if not exists marketplace_item_name on public.marketplace_order_items using hash (product_name);

alter table public.marketplace_import_batches enable row level security;
alter table public.marketplace_orders enable row level security;
alter table public.marketplace_order_items enable row level security;

revoke all on public.marketplace_import_batches, public.marketplace_orders,
  public.marketplace_order_items from public, anon, authenticated;
grant select, delete on public.marketplace_import_batches to authenticated;
grant insert (channel, file_name, file_size_bytes, row_count, rows_skipped),
  update (status, error_message, completed_at)
  on public.marketplace_import_batches to authenticated;
grant select on public.marketplace_orders, public.marketplace_order_items to authenticated;

drop policy if exists marketplace_batches_admin on public.marketplace_import_batches;
create policy marketplace_batches_admin on public.marketplace_import_batches
  for all to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()) and imported_by = (select auth.uid()));
drop policy if exists marketplace_batches_client_update on public.marketplace_import_batches;
create policy marketplace_batches_client_update on public.marketplace_import_batches
  as restrictive for update to authenticated using (status = 'processing')
  with check (status = 'failed');

drop policy if exists marketplace_orders_admin on public.marketplace_orders;
create policy marketplace_orders_admin on public.marketplace_orders
  for all to authenticated using ((select public.is_admin()))
  with check ((select public.is_admin()) and imported_by = (select auth.uid()));
drop policy if exists marketplace_items_admin on public.marketplace_order_items;
create policy marketplace_items_admin on public.marketplace_order_items
  for all to authenticated using ((select public.is_admin()))
  with check (
    (select public.is_admin()) and exists (
      select 1 from public.marketplace_orders o
      where o.id = marketplace_order_id and o.imported_by = (select auth.uid())
    )
  );

-- Tiap panggilan menyimpan pesanan beserta item secara atomik. Hanya batch selesai
-- dihitung sebagai penjualan. Tidak ada penulisan ke tabel storefront.
create or replace function public.import_marketplace_chunk(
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
      payment_method, shipping_courier, order_total, row_hash, imported_by
    ) values (
      p_batch_id, v_batch.channel, v_order->>'external_order_id', v_order->>'external_order_status',
      (v_order->>'order_date')::timestamptz, v_order->>'payment_method',
      v_order->>'shipping_courier', (v_order->>'order_total')::numeric, v_order->>'row_hash', auth.uid()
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
      marketplace_order_id, product_name, sku, variation, quantity, unit_price, line_total, row_hash
    )
    select v_order_id, i.product_name, i.sku, i.variation, i.quantity, i.unit_price, i.line_total, i.row_hash
    from jsonb_to_recordset(v_order->'items') as i(
      product_name text, sku text, variation text, quantity integer, unit_price numeric,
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

create or replace function public.marketplace_summary(
  p_channel text default null, p_from timestamptz default null, p_until timestamptz default null
)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_summary jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Akses admin diperlukan' using errcode = '42501';
  end if;
  with filtered as (
    select o.id, o.order_total,
      coalesce(o.external_order_status, '') !~* '(batal|cancel|refund)' as counts_as_sale
    from public.marketplace_orders o
    join public.marketplace_import_batches b on b.id = o.batch_id
    where b.status = 'completed'
      and (p_channel is null or o.channel = p_channel)
      and (p_from is null or o.order_date >= p_from)
      and (p_until is null or o.order_date < p_until)
  ), products as (
    select i.product_name, sum(i.quantity) as quantity,
      sum(i.quantity) filter (where f.counts_as_sale) as sold
    from filtered f join public.marketplace_order_items i on i.marketplace_order_id = f.id
    group by i.product_name
  )
  select jsonb_build_object(
    'revenue', coalesce((select sum(order_total) from filtered where counts_as_sale), 0),
    'orders', (select count(*) from filtered),
    'items', coalesce((select sum(quantity) from products), 0),
    'top_product', (select product_name from products where sold > 0 order by sold desc, product_name limit 1)
  ) into v_summary;
  return v_summary;
end;
$$;

create or replace function public.marketplace_existing_orders(p_channel text, p_ids text[])
returns table (external_order_id text, batch_status text)
language sql stable security invoker set search_path = ''
as $$
  select o.external_order_id, b.status
  from public.marketplace_orders o join public.marketplace_import_batches b on b.id = o.batch_id
  where o.channel = p_channel and o.external_order_id = any(p_ids)
    and cardinality(p_ids) <= 500 and b.status in ('completed', 'failed');
$$;

revoke all on function public.import_marketplace_chunk(uuid, jsonb, boolean),
  public.marketplace_summary(text, timestamptz, timestamptz),
  public.marketplace_existing_orders(text, text[]) from public, anon, authenticated;
grant execute on function public.import_marketplace_chunk(uuid, jsonb, boolean),
  public.marketplace_summary(text, timestamptz, timestamptz),
  public.marketplace_existing_orders(text, text[]) to authenticated;

commit;

-- Verifikasi manual
-- select tablename, policyname, roles, cmd from pg_policies where tablename like 'marketplace_%';
-- select has_table_privilege('anon', 'public.marketplace_orders', 'select');
-- select has_function_privilege('anon', 'public.import_marketplace_chunk(uuid,jsonb,boolean)', 'execute');
