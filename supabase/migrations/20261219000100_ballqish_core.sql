begin;

alter default privileges in schema public revoke all on tables from anon, authenticated, public;
alter default privileges revoke execute on functions from public;

create table public.products (
  id uuid primary key default gen_random_uuid(),
  model text, name text not null check (length(trim(name)) > 0),
  category text not null default 'Slip-on', model_type text,
  description text, material text, color text, seo_title text, seo_description text,
  price numeric(14,0) not null check (price >= 0 and price <> 'NaN'::numeric),
  cost_price numeric(14,0) check (cost_price >= 0 and cost_price <> 'NaN'::numeric),
  weight_grams integer check (weight_grams > 0), image_url text,
  gallery_urls jsonb not null default '[]' check (jsonb_typeof(gallery_urls) = 'array'),
  is_b2b boolean not null default true,
  insole_option_ids uuid[] not null default '{}', outsole_option_ids uuid[] not null default '{}',
  status text not null default 'draft' check (status in ('draft','active','archived')),
  stock_mode text not null default 'aggregate' check (stock_mode in ('aggregate','per_size')),
  stock integer, sizes text[],
  min_stock integer not null default 0 check (min_stock >= 0),
  stock_revision bigint not null default 0 check (stock_revision >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((stock_mode = 'aggregate' and stock is not null and stock >= 0 and sizes is not null)
    or (stock_mode = 'per_size' and stock is null and sizes is null)),
  check (status <> 'active' or (weight_grams is not null and (stock_mode = 'per_size' or cardinality(sizes) > 0)))
);

create table public.product_size_stocks (
  product_id uuid not null references public.products(id) on delete cascade,
  size text not null check (size = trim(size) and length(size) between 1 and 40),
  stock integer not null check (stock >= 0),
  updated_at timestamptz not null default now(),
  primary key (product_id, size)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
  request_key uuid not null, request_fingerprint text not null,
  customer_name text not null, customer_phone text not null, customer_address text not null,
  customer_email text, notes text,
  subtotal numeric(14,0) not null check (subtotal >= 0 and subtotal <> 'NaN'::numeric),
  shipping_cost numeric(14,0) not null check (shipping_cost > 0 and shipping_cost <> 'NaN'::numeric),
  cod_fee numeric(14,0) not null default 0 check (cod_fee >= 0 and cod_fee <> 'NaN'::numeric),
  total_amount numeric(14,0) not null check (total_amount = subtotal + shipping_cost + cod_fee),
  payment_method text not null check (payment_method in ('digital','cod')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','pending','paid','refund_pending','refunded','review')),
  fulfillment_status text not null check (fulfillment_status in ('pending_payment','pending_cod_review','ready','processing','shipped','completed','canceled','manual_review','return_pending','returned')),
  status text generated always as (
    case fulfillment_status when 'pending_payment' then 'Menunggu Pembayaran'
      when 'pending_cod_review' then 'Pesanan Baru' when 'ready' then 'Siap Pickup'
      when 'processing' then 'Diproses' when 'shipped' then 'Dikirim'
      when 'completed' then 'Selesai' when 'canceled' then 'Dibatalkan'
      when 'returned' then 'Dikembalikan' else 'Terkendala' end) stored,
  allocation_state text not null check (allocation_state in ('held','committed','released','restocked')),
  hold_expires_at timestamptz not null, stock_committed_at timestamptz,
  stock_released_at timestamptz, stock_restocked_at timestamptz,
  paid_at timestamptz, cod_verified_at timestamptz, shipped_at timestamptz, completed_at timestamptz,
  cancel_reason text, review_reason text, tracking_number text, return_window_ends_at timestamptz,
  shipping_provider text not null check (shipping_provider = 'rajaongkir'),
  courier text not null check (courier = 'jnt'), shipping_service text not null,
  origin_key text not null, destination_key text not null,
  charged_weight_grams integer not null check (charged_weight_grams > 0),
  shipping_eta text, quote_reference text not null, quote_expires_at timestamptz not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id,request_key),
  check ((allocation_state in ('committed','restocked')) = (stock_committed_at is not null)),
  check ((allocation_state = 'released') = (stock_released_at is not null)),
  check ((allocation_state = 'restocked') = (stock_restocked_at is not null))
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
  product_id uuid not null references public.products(id),
  product_name text not null, product_image text, size text not null, sku text,
  stock_mode text not null check (stock_mode in ('aggregate','per_size')),
  outsole_model text, insole_model text, quantity integer not null check (quantity > 0),
  price numeric(14,0) not null check (price >= 0 and price <> 'NaN'::numeric),
  unit_cost numeric(14,0) check (unit_cost >= 0 and unit_cost <> 'NaN'::numeric),
  created_at timestamptz not null default now()
);

create table public.payment_attempts (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
  attempt_key uuid not null, provider text not null check (provider = 'midtrans'),
  environment text not null check (environment in ('sandbox','production')),
  external_order_id text not null, provider_transaction_id text,
  method text not null, provider_status text, review_reason text,
  status text not null check (status in ('creating','pending','unknown','settled','expired','failed','refunded','review')),
  amount numeric(14,0) not null check (amount > 0 and amount <> 'NaN'::numeric),
  refund_amount numeric(14,0) not null default 0 check (refund_amount between 0 and amount),
  provider_expires_at timestamptz, settled_at timestamptz, refunded_at timestamptz,
  applied_at timestamptz, last_verified_at timestamptz, next_check_at timestamptz not null default now(),
  check_attempts integer not null default 0 check (check_attempts >= 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (order_id,attempt_key), unique (provider,environment,external_order_id),
  unique (provider,environment,provider_transaction_id)
);
create unique index payment_attempts_one_active on public.payment_attempts(order_id)
  where status in ('creating','pending','unknown');
create unique index payment_attempts_one_applied on public.payment_attempts(order_id) where applied_at is not null;
create index payment_attempts_pending on public.payment_attempts(next_check_at,id) where status in ('creating','pending','unknown');
create index orders_owner_date on public.orders(user_id,created_at desc,id);
create index orders_held on public.orders(hold_expires_at,id) where allocation_state='held';
create index order_items_order on public.order_items(order_id);
create index order_items_hold on public.order_items(product_id,order_id,size);

create table public.cart_items (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id), variant_key text not null, mode text not null,
  size text not null, stitching text, outsole text, insole text,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (user_id,variant_key)
);
create table public.user_addresses (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  label_name text default 'Rumah', recipient_name text not null, recipient_phone text not null,
  province text, city text, district text, postal_code text, full_address text not null,
  benchmark_notes text, provider_destination_key text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180), is_default boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index user_addresses_owner on public.user_addresses(user_id);
create table public.articles (
  id uuid primary key default gen_random_uuid(), slug text not null unique, title text not null, content text not null,
  excerpt text, cover_image text, category text, author_name text, meta_title text, meta_description text,
  tags text[] not null default '{}', featured_product_ids uuid[] not null default '{}',
  read_time_minutes integer check (read_time_minutes >= 0), views_count integer not null default 0 check (views_count >= 0),
  status text not null default 'Draft' check (status in ('Draft','Published')),
  published_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.admin_emails (email text primary key check (email = lower(trim(email))), created_at timestamptz not null default now());
create table public.sole_options (
  id uuid primary key default gen_random_uuid(), type text not null check (type in ('insole','outsole')),
  name text not null, image_url text not null, is_active boolean not null default true,
  created_at timestamptz not null default now(), unique (type,name)
);

create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from auth.users u join public.admin_emails a on a.email=lower(u.email)
    where u.id=auth.uid() and u.email_confirmed_at is not null
  )
$$;
revoke all on function public.is_admin() from public, anon, authenticated;
grant execute on function public.is_admin() to authenticated;

alter table public.products enable row level security;
alter table public.product_size_stocks enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_attempts enable row level security;
alter table public.cart_items enable row level security;
alter table public.user_addresses enable row level security;
alter table public.articles enable row level security;
alter table public.admin_emails enable row level security;
alter table public.sole_options enable row level security;

revoke all on public.products,public.product_size_stocks,public.orders,public.order_items,
  public.payment_attempts,public.cart_items,public.user_addresses,public.articles,public.admin_emails,public.sole_options
  from public,anon,authenticated;
grant select(id,name,model,model_type,category,description,material,color,seo_title,seo_description,price,weight_grams,
  image_url,gallery_urls,is_b2b,insole_option_ids,outsole_option_ids,status,stock_mode,sizes,created_at)
  on public.products to anon,authenticated;
create policy products_anon on public.products for select to anon using (status='active');
create policy products_authenticated on public.products for select to authenticated using (status='active' or (select public.is_admin()));
grant select,insert,update,delete on public.cart_items,public.user_addresses to authenticated;
create policy cart_owner on public.cart_items for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
create policy addresses_owner on public.user_addresses for all to authenticated using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
grant select on public.articles,public.sole_options to anon,authenticated;
grant insert,update,delete on public.articles,public.sole_options to authenticated;
create policy articles_public on public.articles for select to anon,authenticated using (status='Published' and published_at<=now());
create policy articles_admin on public.articles for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy sole_public on public.sole_options for select to anon,authenticated using (is_active);
create policy sole_admin on public.sole_options for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
grant select(id,user_id,status,payment_status,fulfillment_status,subtotal,shipping_cost,cod_fee,total_amount,tracking_number,
  courier,shipping_service,shipping_eta,created_at,completed_at) on public.orders to authenticated;
grant select(id,order_id,product_id,product_name,product_image,size,quantity,price,sku,insole_model,outsole_model,created_at)
  on public.order_items to authenticated;
create policy orders_owner on public.orders for select to authenticated using (user_id=(select auth.uid()) or (select public.is_admin()));
create policy order_items_owner on public.order_items for select to authenticated using (exists (
  select from public.orders o where o.id=order_id and (o.user_id=(select auth.uid()) or (select public.is_admin()))
));
create view public.product_sales_stats with (security_barrier=true) as
  select p.id as product_id, coalesce(sum(i.quantity) filter (where o.fulfillment_status='completed'
    and o.payment_status='paid'),0)::bigint as total_sold
  from public.products p left join public.order_items i on i.product_id=p.id
  left join public.orders o on o.id=i.order_id where p.status='active' group by p.id;
revoke all on public.product_sales_stats from public,anon,authenticated;
grant select on public.product_sales_stats to anon,authenticated;

insert into storage.buckets (id,name,public) values ('product-image','product-image',true),('article-drafts','article-drafts',false);
create policy ballqish_media_admin on storage.objects for all to authenticated
  using (bucket_id in ('product-image','article-drafts') and (select public.is_admin()))
  with check (bucket_id in ('product-image','article-drafts') and (select public.is_admin()));

commit;
