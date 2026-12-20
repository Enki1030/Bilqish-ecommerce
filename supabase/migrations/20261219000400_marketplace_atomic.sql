-- Ported from Ballqish Foundation for a fresh local schema.

-- Apply after marketplace-analytics-phase2.sql. One request = one database transaction.
begin;

alter table public.marketplace_import_batches
  add column if not exists request_digest text,
  add column if not exists recovery_result jsonb;
alter table public.marketplace_order_items
  add column if not exists external_item_id text
    check (char_length(external_item_id) between 1 and 128);
create unique index if not exists marketplace_external_item
  on public.marketplace_order_items (marketplace_order_id, external_item_id)
  where external_item_id is not null;

create or replace function public.import_marketplace_atomic(
  p_request_id uuid, p_channel text, p_file_name text, p_file_size integer,
  p_rows integer, p_skipped integer, p_orders jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request text;
  v_batch public.marketplace_import_batches%rowtype;
  v_order public.marketplace_orders%rowtype;
  v_input jsonb;
  v_items jsonb;
  v_order_id uuid;
  v_status text;
  v_line_count integer;
  v_inserted integer := 0;
  v_updated integer := 0;
  v_recovered integer := 0;
  v_unchanged integer := 0;
  v_inserted_items integer := 0;
  v_skipped integer;
  v_affected integer;
  v_changed boolean;
  v_result jsonb;
begin
  if v_user is null or not public.is_admin() then
    raise exception 'Akses admin diperlukan' using errcode = '42501';
  end if;
  if p_request_id is null or p_channel is null or p_channel not in ('shopee', 'tokopedia', 'tiktokshop', 'lazada', 'other')
     or p_rows is null or p_rows not between 1 and 5000 or p_skipped is null or p_skipped not between 0 and p_rows
     or jsonb_typeof(p_orders) is distinct from 'array' then
    raise exception 'Format impor tidak valid' using errcode = '22023';
  end if;
  if jsonb_array_length(p_orders) not between 1 and 5000 or pg_column_size(p_orders) > 16777216
     or exists (select 1 from jsonb_array_elements(p_orders) o where
       nullif(o->>'external_order_id','') is null or jsonb_typeof(o->'items') is distinct from 'array') then
    raise exception 'Data atau ukuran impor tidak valid' using errcode = '22023';
  end if;
  if (select count(distinct o->>'external_order_id') from jsonb_array_elements(p_orders) o)
       <> jsonb_array_length(p_orders) then
    raise exception 'ID pesanan berulang dalam batch' using errcode = '22023';
  end if;
  if (select sum(jsonb_array_length(o->'items')) from jsonb_array_elements(p_orders) o) + p_skipped <> p_rows then
    raise exception 'Jumlah baris impor tidak cocok' using errcode = '22023';
  end if;

  v_request := md5(jsonb_build_array(p_channel, p_file_name, p_file_size, p_rows, p_skipped, p_orders)::text);
  -- Coordinate concurrent v3 imports and updates of existing batch records.
  lock table public.marketplace_import_batches in share row exclusive mode;
  select * into v_batch from public.marketplace_import_batches where id = p_request_id;
  if found then
    if v_batch.imported_by = v_user and v_batch.request_digest = v_request and v_batch.recovery_result is not null then
      return v_batch.recovery_result;
    end if;
    raise exception 'Identitas permintaan sudah digunakan' using errcode = '22023';
  end if;
  insert into public.marketplace_import_batches
    (id, channel, file_name, file_size_bytes, row_count, rows_skipped, status, imported_by, request_digest, completed_at)
  values (p_request_id, p_channel, p_file_name, p_file_size, p_rows, p_skipped, 'completed', v_user, v_request, now());

  v_skipped := p_skipped;
  for v_input in select value from jsonb_array_elements(p_orders)
  loop
    v_items := v_input->'items';
    v_line_count := jsonb_array_length(v_items);
    if v_line_count < 1 or exists (
      select 1 from jsonb_array_elements(v_items) i
      group by coalesce(i->>'external_item_id', i->>'row_hash') having count(*) > 1
    ) then
      raise exception 'Baris item kosong atau identitas item berulang' using errcode = '22023';
    end if;

    select * into v_order from public.marketplace_orders
      where channel = p_channel and external_order_id = v_input->>'external_order_id' for update;
    v_changed := false;
    if not found then
      insert into public.marketplace_orders (
        batch_id, channel, external_order_id, external_order_status, order_date, payment_method,
        shipping_courier, order_total, payment_total, return_status, row_hash, imported_by
      ) values (
        p_request_id, p_channel, v_input->>'external_order_id', v_input->>'external_order_status',
        (v_input->>'order_date')::timestamptz, v_input->>'payment_method', v_input->>'shipping_courier',
        (v_input->>'order_total')::numeric, (v_input->>'payment_total')::numeric,
        v_input->>'return_status', v_input->>'row_hash', v_user
      ) returning id into v_order_id;
      v_inserted := v_inserted + 1;
      v_changed := true;
    else
      v_order_id := v_order.id;
      select status into v_status from public.marketplace_import_batches where id = v_order.batch_id;
      if v_status = 'processing' then
        raise exception 'Pesanan masih dikunci batch lama' using errcode = '55000';
      end if;
      if v_status = 'failed' then
        -- Legacy failed-batch rows were never visible in reports. Replace only the rows present in this report.
        delete from public.marketplace_order_items where marketplace_order_id = v_order_id;
        update public.marketplace_orders set batch_id = p_request_id,
          order_date = (v_input->>'order_date')::timestamptz where id = v_order_id;
        v_recovered := v_recovered + 1;
        v_changed := true;
      elsif v_order.order_date is distinct from (v_input->>'order_date')::timestamptz then
        raise exception 'ID pesanan bertabrakan dengan tanggal yang berbeda' using errcode = '22023';
      elsif exists (select 1 from public.marketplace_order_items where marketplace_order_id = v_order_id and external_item_id is null)
        or exists (select 1 from jsonb_array_elements(v_items) i where i->>'external_item_id' is null) then
        -- An export without stable line IDs may update order metadata only when the line multiset agrees.
        if exists (
          with old_lines as (
            select jsonb_build_array(product_name, sku, variation, quantity, returned_quantity, unit_price, line_total) as item
            from public.marketplace_order_items where marketplace_order_id = v_order_id
          ), new_lines as (
            select jsonb_build_array(i.product_name, i.sku, i.variation, i.quantity, i.returned_quantity, i.unit_price, i.line_total) as item
            from jsonb_to_recordset(v_items) i(product_name text, sku text, variation text, quantity integer,
              returned_quantity integer, unit_price numeric, line_total numeric)
          )
          (select item from old_lines except all select item from new_lines)
          union all (select item from new_lines except all select item from old_lines)
        ) then
          raise exception 'Item berubah tanpa identitas baris yang dapat direkonsiliasi' using errcode = '22023';
        end if;
        v_items := '[]'::jsonb;
      elsif exists (
        select 1 from public.marketplace_order_items i where i.marketplace_order_id = v_order_id
          and not exists (select 1 from jsonb_array_elements(v_items) j where j->>'external_item_id' = i.external_item_id)
      ) then
        raise exception 'Ekspor tidak mencakup semua ID item pesanan yang sudah tercatat' using errcode = '22023';
      end if;
    end if;

    insert into public.marketplace_order_items (
      marketplace_order_id, external_item_id, product_name, sku, variation, quantity,
      returned_quantity, unit_price, line_total, row_hash
    )
    select v_order_id, i.external_item_id, i.product_name, i.sku, i.variation, i.quantity,
      i.returned_quantity, i.unit_price, i.line_total, i.row_hash
    from jsonb_to_recordset(v_items) i(external_item_id text, product_name text, sku text, variation text,
      quantity integer, returned_quantity integer, unit_price numeric, line_total numeric, row_hash text)
    on conflict (marketplace_order_id, external_item_id) where external_item_id is not null
    do update set product_name = excluded.product_name, sku = excluded.sku, variation = excluded.variation,
      quantity = excluded.quantity, returned_quantity = coalesce(excluded.returned_quantity, marketplace_order_items.returned_quantity),
      unit_price = excluded.unit_price, line_total = excluded.line_total
    where (marketplace_order_items.product_name, marketplace_order_items.sku, marketplace_order_items.variation,
           marketplace_order_items.quantity, marketplace_order_items.returned_quantity, marketplace_order_items.unit_price,
           marketplace_order_items.line_total) is distinct from
          (excluded.product_name, excluded.sku, excluded.variation, excluded.quantity,
           coalesce(excluded.returned_quantity, marketplace_order_items.returned_quantity), excluded.unit_price, excluded.line_total);
    get diagnostics v_affected = row_count;
    if v_order.id is null or v_status = 'failed' then
      v_inserted_items := v_inserted_items + v_affected;
    end if;
    v_changed := v_changed or v_affected > 0;

    if v_order.id is not null then
      update public.marketplace_orders o set
        external_order_status = coalesce(v_input->>'external_order_status', o.external_order_status),
        payment_method = coalesce(v_input->>'payment_method', o.payment_method),
        shipping_courier = coalesce(v_input->>'shipping_courier', o.shipping_courier),
        payment_total = coalesce((v_input->>'payment_total')::numeric, o.payment_total),
        order_total = coalesce((v_input->>'payment_total')::numeric, o.payment_total, (v_input->>'order_total')::numeric),
        return_status = coalesce(v_input->>'return_status', o.return_status)
      where o.id = v_order_id and
        (o.external_order_status,o.payment_method,o.shipping_courier,o.payment_total,o.order_total,o.return_status)
        is distinct from
        (coalesce(v_input->>'external_order_status', o.external_order_status), coalesce(v_input->>'payment_method', o.payment_method),
         coalesce(v_input->>'shipping_courier', o.shipping_courier), coalesce((v_input->>'payment_total')::numeric, o.payment_total),
         coalesce((v_input->>'payment_total')::numeric, o.payment_total, (v_input->>'order_total')::numeric),
         coalesce(v_input->>'return_status', o.return_status));
      get diagnostics v_affected = row_count;
      if v_status <> 'failed' and (v_changed or v_affected > 0) then
        v_updated := v_updated + 1;
      elsif not v_changed and v_affected = 0 then
        v_unchanged := v_unchanged + 1;
        v_skipped := v_skipped + v_line_count;
      end if;
    end if;
    v_status := null;
  end loop;

  v_result := jsonb_build_object('orders_inserted', v_inserted, 'items_inserted', v_inserted_items,
    'rows_skipped', v_skipped, 'orders_updated', v_updated, 'orders_recovered', v_recovered,
    'orders_unchanged', v_unchanged);
  update public.marketplace_import_batches set orders_inserted = v_inserted, items_inserted = v_inserted_items,
    rows_skipped = v_skipped, recovery_result = v_result where id = p_request_id;
  return v_result;
end;
$$;

revoke all on function public.import_marketplace_atomic(uuid,text,text,integer,integer,integer,jsonb)
  from public, anon, authenticated;
grant execute on function public.import_marketplace_atomic(uuid,text,text,integer,integer,integer,jsonb) to authenticated;

-- Prevent bulk deletion of completed imports, including legacy data that v3 may have corrected.
drop policy if exists marketplace_batches_admin_delete on public.marketplace_import_batches;
create policy marketplace_batches_admin_delete on public.marketplace_import_batches
  as restrictive for delete to authenticated using (status <> 'completed');

commit;
