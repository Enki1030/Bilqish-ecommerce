begin;

alter table public.cart_items
  add column insole_id uuid references public.sole_options(id) on delete restrict,
  add column outsole_id uuid references public.sole_options(id) on delete restrict;

create function public.assign_article_publication_time() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.status='Draft' then
    new.published_at:=null;
  elsif tg_op='INSERT' then
    new.published_at:=now();
  elsif old.status is distinct from new.status or old.published_at is null then
    new.published_at:=now();
  else
    new.published_at:=old.published_at;
  end if;
  return new;
end $$;
revoke all on function public.assign_article_publication_time() from public,anon,authenticated;
create trigger articles_publication_time before insert or update on public.articles
  for each row execute function public.assign_article_publication_time();

create function public.save_admin_product(target uuid, fields jsonb, size_balances jsonb default null)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare
  input public.products%rowtype;
  existing public.products%rowtype;
  product_id uuid;
  offered_sizes text[];
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if jsonb_typeof(fields) is distinct from 'object' or fields ?| array['id','stock_revision','created_at','updated_at'] then
    raise exception 'Invalid product fields';
  end if;
  if target is not null then
    perform public.lock_stock_products(array[target]);
    select * into strict existing from public.products where id=target;
    if size_balances is not null then raise exception 'Use the stock adjustment controls'; end if;
  end if;
  input := jsonb_populate_record(existing,fields);
  if input.sizes is not null then
    if exists (select from unnest(input.sizes) as s(size) where size is null or size<>trim(size) or length(size) not between 1 and 40)
      or cardinality(input.sizes) <> (select count(distinct size) from unnest(input.sizes) as s(size)) then
      raise exception 'Invalid or duplicate sizes';
    end if;
  end if;
  if target is null then
    input.stock_mode := coalesce(input.stock_mode,'aggregate');
    if input.stock_mode='per_size' then
      if jsonb_typeof(size_balances) is distinct from 'object' or size_balances='{}'::jsonb then
        raise exception 'Enter stock for each size';
      end if;
      if exists (select from jsonb_each(size_balances) e where length(e.key) not between 1 and 40
        or e.key<>trim(e.key) or jsonb_typeof(e.value)<>'number' or e.value::text !~ '^[0-9]{1,10}$') then
        raise exception 'Invalid size balance';
      end if;
      offered_sizes:=array(select jsonb_object_keys(size_balances));
      if input.sizes is not null and (not offered_sizes @> input.sizes or not input.sizes @> offered_sizes) then
        raise exception 'Sizes do not match entered balances';
      end if;
      input.stock:=null;
      input.sizes:=null;
    elsif size_balances is not null then
      raise exception 'Aggregate products cannot have size balances';
    end if;
  else
    if input.stock_mode is distinct from existing.stock_mode or input.stock is distinct from existing.stock then
      raise exception 'Use the stock adjustment controls';
    end if;
    if input.sizes is distinct from existing.sizes
      and exists (select from public.order_items i join public.orders o on o.id=i.order_id where i.product_id=target
        and not coalesce(i.size=any(input.sizes),false) and
        (o.allocation_state='held' or (o.allocation_state='committed' and
          (o.fulfillment_status<>'completed' or o.return_window_ends_at is null or o.return_window_ends_at>=now())))) then
      raise exception 'An active allocation uses a removed size';
    end if;
  end if;
  if exists (
    select from unnest(coalesce(input.insole_option_ids,'{}')) as option(id)
    where not exists (select from public.sole_options s where s.id=option.id and s.type='insole'
      and (s.is_active or s.id=any(existing.insole_option_ids)))
  ) or exists (
    select from unnest(coalesce(input.outsole_option_ids,'{}')) as option(id)
    where not exists (select from public.sole_options s where s.id=option.id and s.type='outsole'
      and (s.is_active or s.id=any(existing.outsole_option_ids)))
  ) then raise exception 'Invalid footwear option'; end if;

  if target is null then
    insert into public.products(name,model,model_type,category,description,material,color,seo_title,seo_description,
      price,cost_price,weight_grams,image_url,gallery_urls,is_b2b,insole_option_ids,outsole_option_ids,
      status,stock_mode,stock,sizes,min_stock)
    values(input.name,input.model,input.model_type,coalesce(input.category,'Slip-on'),input.description,input.material,
      input.color,input.seo_title,input.seo_description,input.price,input.cost_price,input.weight_grams,input.image_url,
      coalesce(input.gallery_urls,'[]'),coalesce(input.is_b2b,true),coalesce(input.insole_option_ids,'{}'),
      coalesce(input.outsole_option_ids,'{}'),coalesce(input.status,'draft'),input.stock_mode,input.stock,input.sizes,
      coalesce(input.min_stock,0)) returning id into product_id;
    if input.stock_mode='per_size' then
      insert into public.product_size_stocks(product_id,size,stock)
        select product_id,e.key,e.value::integer from jsonb_each_text(size_balances) e;
    end if;
  else
    update public.products set name=input.name,model=input.model,model_type=input.model_type,category=input.category,
      description=input.description,material=input.material,color=input.color,seo_title=input.seo_title,
      seo_description=input.seo_description,price=input.price,cost_price=input.cost_price,weight_grams=input.weight_grams,
      image_url=input.image_url,gallery_urls=input.gallery_urls,is_b2b=input.is_b2b,
      insole_option_ids=input.insole_option_ids,outsole_option_ids=input.outsole_option_ids,status=input.status,
      sizes=input.sizes,min_stock=input.min_stock,updated_at=now(),
      stock_revision=stock_revision+(case when input.sizes is distinct from existing.sizes then 1 else 0 end)
      where id=target returning id into product_id;
  end if;
  return product_id;
end $$;

revoke all on function public.save_admin_product(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_admin_product(uuid,jsonb,jsonb) to authenticated;

commit;
