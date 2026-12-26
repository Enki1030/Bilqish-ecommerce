begin;

alter table public.order_items
  alter column product_id drop not null,
  drop constraint order_items_product_id_fkey,
  add constraint order_items_product_id_fkey foreign key (product_id)
    references public.products(id) on delete set null;

create function public.delete_admin_product(target uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then
    raise exception 'Admin required' using errcode='42501';
  end if;

  perform public.lock_stock_products(array[target]);
  if exists (
    select from public.order_items i join public.orders o on o.id=i.order_id
    where i.product_id=target and (
      o.allocation_state='held'
      or o.fulfillment_status not in ('completed','canceled','returned')
      or o.payment_status in ('pending','refund_pending','review')
      or (o.allocation_state='committed' and o.return_window_ends_at>=now())
    )
  ) then
    raise exception 'Product is linked to an open order' using errcode='55000';
  end if;

  delete from public.cart_items where product_id=target;
  delete from public.products where id=target;
  return found;
end $$;

revoke all on function public.delete_admin_product(uuid) from public,anon,authenticated;
grant execute on function public.delete_admin_product(uuid) to authenticated;

commit;
