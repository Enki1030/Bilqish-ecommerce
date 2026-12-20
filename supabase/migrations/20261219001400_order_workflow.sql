begin;

alter table public.orders
  drop constraint orders_fulfillment_status_check,
  add constraint orders_fulfillment_status_check check (fulfillment_status in (
    'pending_payment','pending_cod_review','ready','processing','shipped','completed','canceled',
    'manual_review','return_pending','returned','delivery_issue'
  ));

-- A settled digital order stays in ready until an admin explicitly starts processing.
create or replace function public.advance_admin_order(target uuid, operation text, tracking text default null,
  return_days integer default null)
returns text language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  o:=public.lock_order_for_stock(target);
  if operation='complete' and o.fulfillment_status='shipped' and o.payment_status='paid'
    and o.allocation_state='committed' and (return_days is null or return_days between 0 and 90) then
    update public.orders set fulfillment_status='completed',completed_at=now(),
      return_window_ends_at=case when return_days is not null then now()+make_interval(days=>return_days) end,updated_at=now() where id=target;
  elsif operation='report_issue' and o.fulfillment_status='shipped' and o.payment_status='paid'
    and o.allocation_state='committed' then
    update public.orders set fulfillment_status='delivery_issue',updated_at=now() where id=target;
  elsif operation='resume_delivery' and o.fulfillment_status='delivery_issue' and o.payment_status='paid'
    and o.allocation_state='committed' then
    update public.orders set fulfillment_status='shipped',updated_at=now() where id=target;
  elsif o.payment_method='cod' then
    return public.change_cod_order(target,operation,tracking);
  elsif operation='process' and o.fulfillment_status='ready' and o.payment_status='paid' then
    update public.orders set fulfillment_status='processing',updated_at=now() where id=target;
  elsif operation='dispatch' and o.fulfillment_status='processing' and o.payment_status='paid'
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

commit;
