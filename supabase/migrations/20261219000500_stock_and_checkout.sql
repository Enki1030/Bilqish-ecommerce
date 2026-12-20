begin;

create function public.refresh_address_shipping_revision() returns trigger
language plpgsql set search_path='' as $$
begin
  if row(new.province,new.city,new.district,new.postal_code,new.full_address,new.latitude,new.longitude)
    is distinct from row(old.province,old.city,old.district,old.postal_code,old.full_address,old.latitude,old.longitude)
  then new.provider_destination_key:=null; end if;
  new.updated_at:=clock_timestamp();
  return new;
end $$;
revoke all on function public.refresh_address_shipping_revision() from public,anon,authenticated;
create trigger user_addresses_shipping_revision before update on public.user_addresses for each row
  execute function public.refresh_address_shipping_revision();

revoke insert,update on public.user_addresses from authenticated;
grant insert(user_id,label_name,recipient_name,recipient_phone,province,city,district,postal_code,full_address,
  benchmark_notes,latitude,longitude,is_default),
  update(label_name,recipient_name,recipient_phone,province,city,district,postal_code,full_address,
  benchmark_notes,latitude,longitude,is_default) on public.user_addresses to authenticated;
grant select(id,price,weight_grams,status) on public.products to service_role;
grant select(id,user_id,recipient_name,recipient_phone,full_address,postal_code,provider_destination_key,updated_at),
  update(provider_destination_key) on public.user_addresses to service_role;

-- VOLATILE and READ COMMITTED are deliberate. Stock queries run as separate
-- statements after locking parents, so they see holds committed by the last writer.
create function public.lock_stock_products(ids uuid[]) returns void
language plpgsql volatile set search_path='' as $$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Stock writes require READ COMMITTED';
  end if;
  perform p.id from public.products p where p.id=any(ids) order by p.id for update;
end $$;
revoke all on function public.lock_stock_products(uuid[]) from public,anon,authenticated;

create function public.stock_held(product uuid, shoe_size text) returns bigint
language sql volatile set search_path='' as $$
  select coalesce(sum(i.quantity),0) from public.order_items i join public.orders o on o.id=i.order_id
  where i.product_id=product and (shoe_size is null or i.size=shoe_size) and o.allocation_state='held'
$$;
revoke all on function public.stock_held(uuid,text) from public,anon,authenticated;

create view public.catalog_size_availability with (security_barrier=true) as
  select p.id as product_id, a.size, greatest(0, a.physical - public.stock_held(p.id,a.hold_size)) as available
  from public.products p cross join lateral (
    select s as size, p.stock as physical, null::text as hold_size from unnest(p.sizes) s where p.stock_mode='aggregate'
    union all
    select s.size,s.stock,s.size from public.product_size_stocks s where s.product_id=p.id and p.stock_mode='per_size'
  ) a where p.status='active';
-- A scoped definer query exposes no stock ledger rows to the caller.
create function public.get_catalog_availability(product uuid) returns table(size text,available bigint)
language sql volatile security definer set search_path='' as $$
  select v.size,v.available from public.catalog_size_availability v where v.product_id=product order by v.size
$$;
revoke all on public.catalog_size_availability from public,anon,authenticated;
revoke all on function public.get_catalog_availability(uuid) from public,anon,authenticated;
grant execute on function public.get_catalog_availability(uuid) to anon,authenticated;

create function public.get_admin_stock(product uuid)
returns table(stock_mode text,size text,physical bigint,held bigint,available bigint,revision bigint)
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  return query select p.stock_mode,null::text,p.stock::bigint,h.units,p.stock::bigint-h.units,p.stock_revision
    from public.products p cross join lateral (select public.stock_held(p.id,null) as units) h
    where p.id=product and p.stock_mode='aggregate'
  union all
    select p.stock_mode,s.size,s.stock::bigint,h.units,s.stock::bigint-h.units,p.stock_revision
    from public.products p join public.product_size_stocks s on s.product_id=p.id
    cross join lateral (select public.stock_held(p.id,s.size) as units) h
    where p.id=product and p.stock_mode='per_size' order by 2;
end $$;
revoke all on function public.get_admin_stock(uuid) from public,anon,authenticated;
grant execute on function public.get_admin_stock(uuid) to authenticated;

create function public.list_admin_products() returns setof jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  return query select to_jsonb(p) || case when p.stock_mode='per_size' then
      jsonb_build_object('stock',coalesce(s.qty,0),'sizes',coalesce(s.sizes,'{}')) else '{}'::jsonb end
    from public.products p left join lateral (
      select sum(x.stock) as qty,array_agg(x.size order by x.size) as sizes
      from public.product_size_stocks x where x.product_id=p.id
    ) s on p.stock_mode='per_size' order by p.created_at desc,p.id;
end $$;
revoke all on function public.list_admin_products() from public,anon,authenticated;
grant execute on function public.list_admin_products() to authenticated;

create function public.adjust_product_stock(product uuid, shoe_size text, delta integer, expected_revision bigint)
returns bigint language plpgsql volatile security definer set search_path='' as $$
declare p public.products%rowtype; existing integer; balance bigint; revision bigint;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if delta is null or expected_revision is null then raise exception 'Missing adjustment inputs'; end if;
  perform public.lock_stock_products(array[product]);
  select * into strict p from public.products where id=product;
  if p.stock_revision<>expected_revision then raise exception 'Stock revision changed' using errcode='40001'; end if;
  if p.stock_mode='aggregate' and shoe_size is null then existing:=p.stock;
  elsif p.stock_mode='per_size' and shoe_size is not null then
    select stock into strict existing from public.product_size_stocks where product_id=product and size=shoe_size;
  else raise exception 'Stock adjustment does not match product mode'; end if;
  balance:=existing::bigint+delta;
  if balance < public.stock_held(product,shoe_size) or balance > 2147483647 then raise exception 'Invalid stock balance'; end if;
  if p.stock_mode='aggregate' then update public.products set stock=balance where id=product;
  else update public.product_size_stocks set stock=balance,updated_at=now() where product_id=product and size=shoe_size; end if;
  update public.products set stock_revision=stock_revision+1,updated_at=now() where id=product returning stock_revision into revision;
  return revision;
end $$;
revoke all on function public.adjust_product_stock(uuid,text,integer,bigint) from public,anon,authenticated;
grant execute on function public.adjust_product_stock(uuid,text,integer,bigint) to authenticated;

create function public.change_product_stock_mode(product uuid, expected_revision bigint, target_mode text, target_size_stock jsonb)
returns bigint language plpgsql volatile security definer set search_path='' as $$
declare p public.products%rowtype; total bigint; allocated bigint; revision bigint; available_sizes text[];
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  perform public.lock_stock_products(array[product]);
  select * into strict p from public.products where id=product;
  if expected_revision is null or p.stock_revision<>expected_revision then raise exception 'Stock revision changed' using errcode='40001'; end if;
  if target_mode not in ('aggregate','per_size') or target_mode is null or target_mode=p.stock_mode then raise exception 'Invalid stock mode change'; end if;
  if exists (select from public.order_items i join public.orders o on o.id=i.order_id where i.product_id=product and
    (o.allocation_state='held' or (o.allocation_state='committed' and
      (o.fulfillment_status<>'completed' or o.return_window_ends_at is null or o.return_window_ends_at>=now()))))
  then raise exception 'Existing allocations or returns block stock mode change'; end if;
  if target_mode='per_size' then
    if jsonb_typeof(target_size_stock) is distinct from 'object' then raise exception 'Size balances must be an object'; end if;
    if exists (select from jsonb_each(target_size_stock) e where jsonb_typeof(e.value)<>'number' or e.value::text !~ '^[0-9]{1,10}$')
    then raise exception 'Invalid size balance'; end if;
    select coalesce(sum(e.value::bigint),0),array_agg(e.key order by e.key)
      into allocated,available_sizes from jsonb_each_text(target_size_stock) e;
    if allocated<>p.stock or available_sizes is null or not (available_sizes @> p.sizes and p.sizes @> available_sizes)
    then raise exception 'Size balances must conserve stock and match offered sizes'; end if;
    update public.products set stock_mode='per_size',stock=null,sizes=null where id=product;
    insert into public.product_size_stocks(product_id,size,stock)
      select product,e.key,e.value::integer from jsonb_each_text(target_size_stock) e;
  else
    select coalesce(sum(x.stock),0),array_agg(x.size order by x.size) into total,available_sizes
      from public.product_size_stocks x where x.product_id=product;
    if total>2147483647 then raise exception 'Aggregate stock exceeds integer range'; end if;
    update public.products set stock_mode='aggregate',stock=total,sizes=coalesce(available_sizes,'{}') where id=product;
    delete from public.product_size_stocks where product_id=product;
  end if;
  update public.products set stock_revision=stock_revision+1,updated_at=now() where id=product returning stock_revision into revision;
  return revision;
end $$;
revoke all on function public.change_product_stock_mode(uuid,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.change_product_stock_mode(uuid,bigint,text,jsonb) to authenticated;

-- The trusted backend supplies a verified shipping snapshot; browser roles have no EXECUTE.
create function public.create_reserved_order(
  buyer uuid, request_id uuid, fingerprint text, items jsonb, address jsonb, shipping jsonb,
  method text, expires_at timestamptz
) returns uuid language plpgsql volatile security definer set search_path='' as $$
declare
  existing public.orders%rowtype; ids uuid[]; item record; p public.products%rowtype;
  checked jsonb := '[]'; total numeric := 0; charge numeric;
  physical integer; needed bigint; order_id uuid; weight bigint := 0;
begin
  if buyer is null or request_id is null or coalesce(length(fingerprint),0) not between 1 and 128
    or method is null or method not in ('digital','cod') then raise exception 'Invalid order inputs'; end if;
  -- Serialize replay even when a mismatched request references other products.
  perform pg_advisory_xact_lock(hashtextextended(buyer::text || '/' || request_id::text,0));
  select * into existing from public.orders where user_id=buyer and request_key=request_id;
  if found then
    if existing.request_fingerprint<>fingerprint then raise exception 'Checkout key already used'; end if;
    return existing.id;
  end if;
  if expires_at is null or expires_at<=statement_timestamp() or
    (shipping->>'expires_at')::timestamptz is null or (shipping->>'expires_at')::timestamptz<=statement_timestamp()
  then raise exception 'Expired checkout quote or hold'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100 then
    raise exception 'Invalid cart';
  end if;
  select array_agg(distinct x.product_id) into ids from jsonb_to_recordset(items) x(product_id uuid);
  perform public.lock_stock_products(ids);

  for item in select * from jsonb_to_recordset(items)
    x(product_id uuid,size text,quantity integer,insole_id uuid,outsole_id uuid)
  loop
    select * into strict p from public.products where id=item.product_id and status='active';
    if item.quantity is null or item.quantity not between 1 and 1000 or item.size is null or p.weight_grams is null then
      raise exception 'Invalid product, quantity or size';
    end if;
    if p.stock_mode='aggregate' and (item.size=any(p.sizes)) is not true then raise exception 'Unavailable size'; end if;
    if item.insole_id is not null and (not p.is_b2b or not exists (select from public.sole_options s
      where s.id=item.insole_id and s.type='insole' and s.is_active and s.id=any(p.insole_option_ids))) then
      raise exception 'Unavailable insole';
    end if;
    if item.outsole_id is not null and not exists (select from public.sole_options s
      where s.id=item.outsole_id and s.type='outsole' and s.is_active and s.id=any(p.outsole_option_ids)) then
      raise exception 'Unavailable outsole';
    end if;
    checked:=checked || jsonb_build_array(jsonb_build_object(
      'product_id',p.id,'size',item.size,'stock_mode',p.stock_mode,'quantity',item.quantity,
      'product_name',p.name,'product_image',p.image_url,'sku',p.model,'price',p.price,'unit_cost',p.cost_price,
      'outsole_model',(select name from public.sole_options where id=item.outsole_id),
      'insole_model',(select name from public.sole_options where id=item.insole_id)));
    total:=total+p.price*item.quantity;
    weight:=weight+p.weight_grams::bigint*item.quantity;
  end loop;
  for item in select x.product_id,x.stock_mode,case when x.stock_mode='per_size' then x.size end as size,sum(x.quantity) as units
    from jsonb_to_recordset(checked) x(product_id uuid,size text,stock_mode text,quantity integer)
    group by 1,2,3
  loop
    if item.stock_mode='aggregate' then select stock into strict physical from public.products where id=item.product_id;
    else select stock into strict physical from public.product_size_stocks where product_id=item.product_id and size=item.size; end if;
    needed:=item.units+public.stock_held(item.product_id,item.size);
    if physical<needed then raise exception 'Insufficient stock'; end if;
  end loop;
  charge:=(shipping->>'cost')::numeric;
  if charge is null or charge<>trunc(charge) or charge<1 or charge='NaN'::numeric
    or (shipping->>'weight')::integer is null or (shipping->>'weight')::integer<weight
    or shipping->>'subtotal' is null or (shipping->>'subtotal')::numeric<>total
    or (shipping->>'cod_fee')::numeric is distinct from trunc((shipping->>'cod_fee')::numeric) then
    raise exception 'Shipping quote or catalog price changed';
  end if;
  if method<>'cod' and coalesce((shipping->>'cod_fee')::numeric,0)<>0 then raise exception 'Invalid COD fee'; end if;
  insert into public.orders (user_id,request_key,request_fingerprint,customer_name,customer_phone,customer_address,customer_email,
    subtotal,shipping_cost,cod_fee,total_amount,payment_method,fulfillment_status,allocation_state,hold_expires_at,
    shipping_provider,courier,shipping_service,origin_key,destination_key,charged_weight_grams,shipping_eta,quote_reference,quote_expires_at)
  values (buyer,request_id,fingerprint,address->>'name',address->>'phone',address->>'address',address->>'email',
    total,charge,coalesce((shipping->>'cod_fee')::numeric,0),total+charge+coalesce((shipping->>'cod_fee')::numeric,0),
    method,case when method='cod' then 'pending_cod_review' else 'pending_payment' end,'held',expires_at,
    'rajaongkir','jnt',shipping->>'service',shipping->>'origin',shipping->>'destination',(shipping->>'weight')::integer,
    shipping->>'eta',shipping->>'reference',(shipping->>'expires_at')::timestamptz) returning id into order_id;
  insert into public.order_items(order_id,product_id,product_name,product_image,size,sku,stock_mode,quantity,price,unit_cost,outsole_model,insole_model)
    select order_id,x.product_id,x.product_name,x.product_image,x.size,x.sku,x.stock_mode,x.quantity,x.price,x.unit_cost,x.outsole_model,x.insole_model
    from jsonb_to_recordset(checked) x(product_id uuid,product_name text,product_image text,size text,sku text,stock_mode text,
      quantity integer,price numeric,unit_cost numeric,outsole_model text,insole_model text);
  return order_id;
end $$;
revoke all on function public.create_reserved_order(uuid,uuid,text,jsonb,jsonb,jsonb,text,timestamptz) from public,anon,authenticated;
grant execute on function public.create_reserved_order(uuid,uuid,text,jsonb,jsonb,jsonb,text,timestamptz) to service_role;

commit;
