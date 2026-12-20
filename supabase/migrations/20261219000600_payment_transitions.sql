begin;

create function public.start_payment_attempt(target uuid, attempt uuid, owner_id uuid, channel text)
returns public.payment_attempts language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype; p public.payment_attempts%rowtype;
begin
  select * into strict o from public.orders where id=target and user_id=owner_id for update;
  select * into p from public.payment_attempts where order_id=target and attempt_key=attempt;
  if found then
    if p.method<>channel then raise exception 'Payment request key already used'; end if;
    return p;
  end if;
  if o.payment_method<>'digital' or o.fulfillment_status<>'pending_payment' or o.allocation_state<>'held'
     or o.hold_expires_at<=now() or o.payment_status='paid' then raise exception 'Order does not accept payment'; end if;
  insert into public.payment_attempts(order_id,attempt_key,provider,environment,external_order_id,method,status,amount)
  values(target,attempt,'midtrans','sandbox','ballqish-sb-' || attempt::text,channel,'creating',o.total_amount)
  returning * into p;
  return p;
end $$;

create function public.lock_order_for_stock(target uuid) returns public.orders
language plpgsql volatile set search_path='' as $$
declare o public.orders%rowtype; ids uuid[];
begin
  select array_agg(distinct i.product_id) into ids from public.order_items i where order_id=target;
  perform public.lock_stock_products(ids);
  select * into strict o from public.orders where id=target for update;
  return o;
end $$;

create function public.update_physical_stock(target uuid, direction integer) returns void
language plpgsql volatile set search_path='' as $$
declare x record;
begin
  if direction not in (-1,1) then raise exception 'Invalid stock operation'; end if;
  for x in select i.product_id,p.stock_mode,case when p.stock_mode='per_size' then i.size end as size,sum(i.quantity) as quantity
    from public.order_items i join public.products p on p.id=i.product_id where i.order_id=target group by 1,2,3
  loop
    if x.stock_mode='aggregate' then
      update public.products set stock=stock+direction*x.quantity where id=x.product_id;
    else
      update public.product_size_stocks set stock=stock+direction*x.quantity,updated_at=now()
      where product_id=x.product_id and size=x.size;
    end if;
    if not found then raise exception 'Missing stock allocation'; end if;
  end loop;
  update public.products set stock_revision=stock_revision+1,updated_at=now()
  where id in (select product_id from public.order_items where order_id=target);
end $$;

-- Only a trusted backend that obtained authoritative Midtrans status may call this.
create function public.apply_sandbox_payment(external_id text, transaction_id text, observed_status text, verified_amount numeric)
returns text language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype; p public.payment_attempts%rowtype; target uuid; active_elsewhere boolean;
begin
  select order_id into strict target from public.payment_attempts where provider='midtrans'
    and environment='sandbox' and external_order_id=external_id;
  o:=public.lock_order_for_stock(target);
  select * into strict p from public.payment_attempts where order_id=target and external_order_id=external_id for update;
  if verified_amount is null or p.amount<>verified_amount or o.total_amount<>verified_amount or
    transaction_id is null or length(trim(transaction_id))=0 or
    (p.provider_transaction_id is not null and p.provider_transaction_id<>transaction_id) then
    raise exception 'Payment does not match the order';
  end if;
  if observed_status='settlement' then
    if p.settled_at is not null then return p.status; end if;
    if o.allocation_state='held' and o.fulfillment_status='pending_payment' and o.payment_status<>'paid'
      and not exists (select from public.payment_attempts where order_id=target and applied_at is not null)
    then
      perform public.update_physical_stock(target,-1);
      update public.orders set allocation_state='committed',stock_committed_at=now(),payment_status='paid',
        fulfillment_status='ready',paid_at=now(),updated_at=now() where id=target;
      update public.payment_attempts set status='settled',settled_at=now(),applied_at=now(),
        provider_transaction_id=transaction_id,provider_status=observed_status,last_verified_at=now(),updated_at=now() where id=p.id;
      return 'settled';
    end if;
    update public.payment_attempts set status='review',settled_at=now(),review_reason='late_or_additional_settlement',
      provider_transaction_id=transaction_id,provider_status=observed_status,last_verified_at=now(),updated_at=now() where id=p.id;
    if o.allocation_state='released' then
      update public.orders set fulfillment_status='manual_review',payment_status='review',
        review_reason='late_settlement',updated_at=now() where id=target;
    else
      update public.orders set review_reason='additional_settlement',updated_at=now() where id=target;
    end if;
    return 'review';
  end if;

  if observed_status in ('refund','partial_refund','chargeback','partial_chargeback') then
    update public.payment_attempts set status='review',provider_transaction_id=transaction_id,
      provider_status=observed_status,review_reason='provider_refund_review',last_verified_at=now(),updated_at=now() where id=p.id;
    update public.orders set review_reason='provider_refund_review',
      payment_status=case when p.applied_at is not null and payment_status='paid' then 'refund_pending' else payment_status end,
      updated_at=now() where id=target;
    return 'review';
  end if;
  if p.settled_at is not null or p.status in ('review','refunded','expired','failed') then return p.status; end if;
  if observed_status in ('expire','cancel','deny') then
    update public.payment_attempts set status=case when observed_status='expire' then 'expired' else 'failed' end,
      provider_transaction_id=transaction_id,provider_status=observed_status,last_verified_at=now(),updated_at=now()
      where id=p.id returning * into p;
    select exists(select from public.payment_attempts where order_id=target and id<>p.id and status in ('creating','pending','unknown')) into active_elsewhere;
    if o.allocation_state='held' and o.fulfillment_status='pending_payment' and not active_elsewhere then
      update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled',
        cancel_reason='provider_' || observed_status,updated_at=now() where id=target;
    end if;
    return p.status;
  end if;
  if observed_status='pending' then
    update public.payment_attempts set status='pending',provider_status=observed_status,
      provider_transaction_id=transaction_id,last_verified_at=now(),next_check_at=now()+interval '2 minutes',
      check_attempts=check_attempts+1,updated_at=now() where id=p.id;
    return 'pending';
  end if;
  raise exception 'Unsupported payment outcome';
end $$;

create function public.change_cod_order(target uuid, operation text, tracking text default null)
returns text language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  o:=public.lock_order_for_stock(target);
  if o.payment_method<>'cod' then raise exception 'COD order required'; end if;
  if operation='approve' and o.fulfillment_status='pending_cod_review' and o.allocation_state='held' and o.hold_expires_at>now() then
    update public.orders set cod_verified_at=now(),fulfillment_status='ready',updated_at=now() where id=target;
  elsif operation='dispatch' and o.fulfillment_status='ready' and o.allocation_state='held' and length(trim(tracking)) between 1 and 80 then
    perform public.update_physical_stock(target,-1);
    update public.orders set allocation_state='committed',stock_committed_at=now(),tracking_number=trim(tracking),shipped_at=now(),
      fulfillment_status='shipped',updated_at=now() where id=target;
  elsif operation='receipt' and o.fulfillment_status='shipped' and o.allocation_state='committed' and o.payment_status<>'paid' then
    update public.orders set payment_status='paid',paid_at=now(),updated_at=now() where id=target;
  elsif operation='failed_delivery' and o.fulfillment_status='shipped' and o.allocation_state='committed' and o.payment_status<>'paid' then
    update public.orders set fulfillment_status='return_pending',updated_at=now() where id=target;
  elsif operation='return_sellable' and o.fulfillment_status='return_pending' and o.allocation_state='committed' then
    perform public.update_physical_stock(target,1);
    update public.orders set allocation_state='restocked',stock_restocked_at=now(),fulfillment_status='returned',updated_at=now() where id=target;
  elsif operation='return_damaged' and o.fulfillment_status='return_pending' and o.allocation_state='committed' then
    update public.orders set fulfillment_status='returned',review_reason='return_not_sellable',updated_at=now() where id=target;
  elsif operation='cancel' and o.allocation_state='held' and o.fulfillment_status in ('pending_cod_review','ready') then
    update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled',
      cancel_reason='admin_cod_canceled',updated_at=now() where id=target;
  else
    raise exception 'Invalid COD transition';
  end if;
  return (select fulfillment_status from public.orders where id=target);
end $$;

create function public.release_expired_unstarted_order(target uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
  o:=public.lock_order_for_stock(target);
  if o.allocation_state<>'held' or o.hold_expires_at>now() then return false; end if;
  if o.fulfillment_status='pending_payment' and exists (select from public.payment_attempts where order_id=target)
  then return false; end if;
  if o.fulfillment_status not in ('pending_payment','pending_cod_review') then return false; end if;
  update public.orders set allocation_state='released',stock_released_at=now(),fulfillment_status='canceled',
    cancel_reason='no_attempt_or_cod_review_expired',updated_at=now() where id=target;
  return true;
end $$;

revoke all on function public.start_payment_attempt(uuid,uuid,uuid,text),
  public.lock_order_for_stock(uuid),public.update_physical_stock(uuid,integer),
  public.apply_sandbox_payment(text,text,text,numeric),public.change_cod_order(uuid,text,text),
  public.release_expired_unstarted_order(uuid)
  from public,anon,authenticated;
grant execute on function public.start_payment_attempt(uuid,uuid,uuid,text),
  public.apply_sandbox_payment(text,text,text,numeric),public.release_expired_unstarted_order(uuid) to service_role;
grant execute on function public.change_cod_order(uuid,text,text) to authenticated;

commit;
