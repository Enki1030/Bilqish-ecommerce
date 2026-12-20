begin;

alter table public.payment_attempts add column snap_token text
  check (snap_token is null or length(snap_token) between 1 and 2048),
  add column snap_requested_at timestamptz;

create function public.claim_sandbox_snap(target uuid, buyer uuid, attempt_key uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare p public.payment_attempts%rowtype; o public.orders%rowtype;
begin
  p:=public.start_payment_attempt(target,attempt_key,buyer,'snap');
  select * into strict o from public.orders where id=target;
  if o.fulfillment_status<>'pending_payment' or o.hold_expires_at<=now()
    or o.allocation_state<>'held' or p.status not in ('creating','pending','unknown') then
    raise exception 'Order does not accept payment';
  end if;
  if p.snap_token is not null then
    return jsonb_build_object('status','ready','token',p.snap_token);
  end if;
  update public.payment_attempts set snap_requested_at=now(),updated_at=now()
    where id=p.id and status='creating' and snap_requested_at is null;
  if found then
    return jsonb_build_object('status','claimed','externalId',p.external_order_id,'amount',p.amount,
      'expiresAt',o.hold_expires_at);
  end if;
  return jsonb_build_object('status','processing');
end $$;

create function public.finish_sandbox_snap(external_id text, token text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
  if token is not null and length(token) not between 1 and 2048 then raise exception 'Invalid token'; end if;
  update public.payment_attempts set snap_token=token,
    status=case when token is null then 'unknown' else 'pending' end,
    updated_at=now(),next_check_at=now()
    where external_order_id=external_id and environment='sandbox'
      and status='creating' and snap_requested_at is not null and snap_token is null;
  return found;
end $$;

revoke all on function public.claim_sandbox_snap(uuid,uuid,uuid),
  public.finish_sandbox_snap(text,text) from public,anon,authenticated;
grant execute on function public.claim_sandbox_snap(uuid,uuid,uuid),
  public.finish_sandbox_snap(text,text) to service_role;

create function public.claim_sandbox_reconciliation(batch_size integer default 5)
returns table(external_id text) language sql volatile security definer set search_path='' as $$
  with due as (
    select a.id from public.payment_attempts a
    where a.environment='sandbox' and a.status in ('creating','pending','unknown') and a.next_check_at<=now()
    order by a.next_check_at,a.id limit greatest(0,least(coalesce(batch_size,0),10)) for update skip locked
  )
  update public.payment_attempts p set
    next_check_at=now()+make_interval(mins=>least(60,2+p.check_attempts*2)),
    check_attempts=p.check_attempts+1,updated_at=now()
  from due where p.id=due.id returning p.external_order_id
$$;

create function public.list_expired_unstarted_orders(batch_size integer default 5)
returns table(order_id uuid) language sql stable security definer set search_path='' as $$
  select o.id from public.orders o where o.hold_expires_at<=now() and o.allocation_state='held'
    and (o.fulfillment_status='pending_cod_review' or
      (o.fulfillment_status='pending_payment' and not exists (
        select from public.payment_attempts p where p.order_id=o.id
      )))
  order by o.hold_expires_at,o.id limit greatest(0,least(coalesce(batch_size,0),10))
$$;

revoke all on function public.claim_sandbox_reconciliation(integer),public.list_expired_unstarted_orders(integer)
  from public,anon,authenticated;
grant execute on function public.claim_sandbox_reconciliation(integer),public.list_expired_unstarted_orders(integer)
  to service_role;

commit;
