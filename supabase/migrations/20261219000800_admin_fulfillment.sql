begin;

create function public.list_admin_orders(page_offset integer default 0, page_limit integer default 100)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if page_offset is null or page_offset<0 or page_limit is null or page_limit not between 1 and 100 then
    raise exception 'Invalid order page';
  end if;
  return query
    select jsonb_build_object(
      'id',o.id,'status',o.status,'payment_status',o.payment_status,'payment_method',o.payment_method,
      'fulfillment_status',o.fulfillment_status,'allocation_state',o.allocation_state,
      'tracking_number',o.tracking_number,'created_at',o.created_at,'customer_name',o.customer_name,
      'customer_email',o.customer_email,'customer_phone',o.customer_phone,'customer_address',o.customer_address,
      'notes',o.notes,'total_amount',o.total_amount,'subtotal',o.subtotal,'shipping_cost',o.shipping_cost,
      'order_items',coalesce((select jsonb_agg(to_jsonb(i)-'unit_cost' order by i.id)
        from public.order_items i where i.order_id=o.id),'[]'::jsonb))
    from public.orders o order by o.created_at desc,o.id offset page_offset limit page_limit;
end $$;

create function public.advance_admin_order(target uuid, operation text, tracking text default null,
  return_days integer default null)
returns text language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  o:=public.lock_order_for_stock(target);
  if operation='complete' and o.fulfillment_status='shipped' and o.payment_status='paid'
    and o.allocation_state='committed' and return_days between 0 and 90 then
    update public.orders set fulfillment_status='completed',completed_at=now(),
      return_window_ends_at=now()+make_interval(days=>return_days),updated_at=now() where id=target;
  elsif o.payment_method='cod' then
    return public.change_cod_order(target,operation,tracking);
  elsif operation='process' and o.fulfillment_status='ready' and o.payment_status='paid' then
    update public.orders set fulfillment_status='processing',updated_at=now() where id=target;
  elsif operation='dispatch' and o.fulfillment_status in ('ready','processing') and o.payment_status='paid'
    and o.allocation_state='committed' and length(trim(tracking)) between 1 and 80 then
    update public.orders set fulfillment_status='shipped',shipped_at=now(),tracking_number=trim(tracking),
      updated_at=now() where id=target;
  elsif operation='cancel' and o.fulfillment_status='pending_payment' and o.allocation_state='held'
    and not exists (select from public.payment_attempts where order_id=target) then
    update public.orders set fulfillment_status='canceled',allocation_state='released',
      stock_released_at=now(),cancel_reason='admin_canceled_before_payment',updated_at=now() where id=target;
  else
    raise exception 'Invalid fulfillment transition';
  end if;
  return (select fulfillment_status from public.orders where id=target);
end $$;

revoke all on function public.list_admin_orders(integer,integer),
  public.advance_admin_order(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.list_admin_orders(integer,integer),
  public.advance_admin_order(uuid,text,text,integer) to authenticated;

commit;
