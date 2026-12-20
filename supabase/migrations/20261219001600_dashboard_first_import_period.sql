begin;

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
  where (select public.is_admin())
  having count(o.created_at) > 0;
$$;

create or replace function public.dashboard_sales_report(
  p_channels text[], p_from date, p_to date, p_bucket text default 'day'
)
returns jsonb
language plpgsql stable security definer set search_path = ''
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
    or p_from is null or p_to is null or p_to < p_from
    or p_bucket is null or p_bucket not in ('day', 'week', 'month') then
    raise exception 'Filter analitik tidak valid';
  end if;
  v_from := p_from::timestamp at time zone 'Asia/Jakarta';
  v_until := (p_to + 1)::timestamp at time zone 'Asia/Jakarta';

  with selected as (
    select o.id, o.channel, coalesce(b.completed_at,b.created_at) as created_at, o.payment_total,
      lower(trim(coalesce(o.external_order_status, ''))) as status,
      lower(trim(coalesce(o.return_status, ''))) as return_status
    from public.marketplace_orders o join public.marketplace_import_batches b on b.id = o.batch_id
    where b.status = 'completed' and o.channel = any(p_channels)
      and coalesce(b.completed_at,b.created_at) >= v_from and coalesce(b.completed_at,b.created_at) < v_until
    union all
    select o.id, 'website', period.event_at, case when o.payment_status = 'paid' then o.total_amount end,
      lower(trim(coalesce(o.status, ''))), ''
    from public.orders o
    cross join lateral (values (case when o.fulfillment_status='completed' then o.completed_at else o.created_at end)) period(event_at)
    where 'website' = any(p_channels) and period.event_at >= v_from and period.event_at < v_until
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
  ), catalog_cost as (
    -- Current catalog HPP may estimate a marketplace line only when its SKU matches uniquely.
    select upper(btrim(p.model)) as sku, min(nullif(p.cost_price,0)) as unit_cost
    from public.products p where nullif(btrim(p.model),'') is not null
    group by upper(btrim(p.model)) having count(*)=1
  ), lines as (
    select o.id, o.channel, o.bucket, i.product_name, i.sku, i.variation,
      i.quantity, coalesce(i.returned_quantity, 0) as returned, i.line_total as sales,
      case when coalesce(i.returned_quantity,0)=0 then c.unit_cost*i.quantity end as hpp
    from orders o join public.marketplace_order_items i on i.marketplace_order_id = o.id
    left join catalog_cost c on c.sku=upper(btrim(i.sku))
    where o.channel <> 'website' and o.category = 'completed'
    union all
    select o.id, o.channel, o.bucket, i.product_name, i.sku, i.size,
      i.quantity, 0, i.price * i.quantity, nullif(i.unit_cost,0) * i.quantity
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
  ), costs as (
    select count(*) as total_lines, count(hpp) as covered_lines,
      count(hpp) filter (where channel <> 'website') as estimated_lines,
      sum(sales - hpp) as gross_profit
    from lines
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
    'costs', (select to_jsonb(c) from costs c),
    'trend', coalesce((select jsonb_agg(t order by bucket) from trend t), '[]'::jsonb),
    'channels', coalesce((select jsonb_agg(c order by sales desc, channel) from channels c), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(to_jsonb(r) - 'sales_rank' - 'units_rank' order by sales_rank)
      from ranked r where sales_rank <= 50 or units_rank <= 50), '[]'::jsonb)
  ) into v_report;
  return v_report;
end;
$$;

-- A transaction keeps its first successful batch on reimport; failed batches are relinked by the import RPC.
revoke all on function public.dashboard_sales_report(text[],date,date,text),
  public.dashboard_sales_coverage() from public,anon,authenticated;
grant execute on function public.dashboard_sales_report(text[],date,date,text),
  public.dashboard_sales_coverage() to authenticated;

commit;
