begin;

create function public.set_uniform_size_stock(product uuid, target_stock integer, expected_revision bigint)
returns bigint language plpgsql volatile security definer set search_path='' as $$
declare p public.products%rowtype; revision bigint;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if target_stock is null or target_stock < 0 or expected_revision is null then
    raise exception 'Invalid stock target';
  end if;
  perform public.lock_stock_products(array[product]);
  select * into strict p from public.products where id=product;
  if p.stock_revision<>expected_revision then raise exception 'Stock revision changed' using errcode='40001'; end if;
  if p.stock_mode<>'per_size' then raise exception 'Product must use stock per size'; end if;
  if exists (select from public.product_size_stocks s where s.product_id=product
    and target_stock<public.stock_held(product,s.size)) then
    raise exception 'Target stock is below reserved stock';
  end if;
  update public.product_size_stocks s set stock=target_stock,updated_at=now() where s.product_id=product;
  update public.products set stock_revision=stock_revision+1,updated_at=now() where id=product returning stock_revision into revision;
  return revision;
end $$;

revoke all on function public.set_uniform_size_stock(uuid,integer,bigint) from public,anon,authenticated;
grant execute on function public.set_uniform_size_stock(uuid,integer,bigint) to authenticated;

commit;
