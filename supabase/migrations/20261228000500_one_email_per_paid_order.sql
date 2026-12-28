begin;

alter table public.orders add column notification_destination text;
alter table public.admin_notifications
  add column email_order jsonb,
  add column email_first_attempt_at timestamptz,
  alter column email_status set default 'skipped';
create unique index admin_notifications_one_paid_email
  on public.admin_notifications(order_id) where email_order is not null;

-- Existing dashboard alerts must not all be emailed when the new sender goes live.
update public.admin_notifications set email_status='skipped'
where email_status='pending' and kind<>'test';

-- Resolve the destination from the saved address when reserving the order. Keep
-- only the district and city so the email does not contain the street address.
create function public.snapshot_order_notification_destination() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  select nullif(concat_ws(', ',nullif(trim(a.district),''),nullif(trim(a.city),'')),'')
    into new.notification_destination
  from public.user_addresses a
  where a.user_id=new.user_id and a.full_address=new.customer_address
    and a.provider_destination_key=new.destination_key
  order by a.updated_at desc,a.id limit 1;
  return new;
end $$;
revoke all on function public.snapshot_order_notification_destination() from public,anon,authenticated;
create trigger order_notification_destination before insert on public.orders
  for each row execute function public.snapshot_order_notification_destination();

create or replace function public.queue_paid_order_notification() returns trigger
language plpgsql volatile security definer set search_path='' as $$
declare pairs bigint; items jsonb; email_enabled boolean;
begin
  select coalesce(sum(i.quantity),0),coalesce(jsonb_agg(jsonb_build_object(
    'sku',i.sku,'name',i.product_name,'size',i.size,'quantity',i.quantity,
    'price',i.price,'outsole',i.outsole_model,'insole',i.insole_model
  ) order by i.created_at,i.id),'[]'::jsonb)
  into pairs,items from public.order_items i where i.order_id=new.id;
  select s.enabled and cardinality(s.recipients)>0 and 'new_order'=any(s.kinds)
    into email_enabled from public.admin_notification_settings s where s.only_row;

  insert into public.admin_notifications(kind,dedupe_key,order_id,title,body,link,email_status,email_order)
  values ('new_order','new_order:' || new.id,new.id,
    case when new.is_simulation then '[Simulasi] ' else '' end || 'Pesanan baru #' || upper(left(new.id::text,8)),
    pairs || ' pasang, total Rp ' || replace(to_char(new.total_amount,'FM999,999,999,999,990'),',','.')
      || '. Sudah dibayar dan siap diproses.','/orders?order=' || new.id,
    case when email_enabled then 'pending' else 'skipped' end,
    jsonb_build_object('id',new.id,'paid_at',coalesce(new.paid_at,now()),'simulation',new.is_simulation,
      'destination',new.notification_destination,'service',new.shipping_service,
      'subtotal',new.subtotal,'shipping_cost',new.shipping_cost,'total',new.total_amount,'items',items))
  on conflict do nothing;
  return null;
end $$;

create or replace function public.request_test_notification() returns void
language plpgsql volatile security definer set search_path='' as $$
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  if (select cardinality(recipients) from public.admin_notification_settings where only_row)=0 then
    raise exception 'Isi alamat email terlebih dahulu' using errcode='22023';
  end if;
  insert into public.admin_notifications(kind,dedupe_key,title,body,link,read_at,email_status)
  values ('test','test','Email percobaan','Pengiriman notifikasi Ballqish sudah berfungsi.','/notifications',now(),'pending')
  on conflict (dedupe_key) where resolved_at is null do nothing;
end $$;

create or replace function public.claim_admin_notification_email() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare settings public.admin_notification_settings%rowtype; batch uuid; target bigint;
begin
  select * into strict settings from public.admin_notification_settings where only_row for update;
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now()
    and exists (select from public.admin_notifications b where b.email_batch=n.email_batch and b.email_status='sending'
      and (b.email_recipients is distinct from settings.recipients
        or (b.kind<>'test' and not (settings.enabled and b.kind=any(settings.kinds)))));
  if cardinality(settings.recipients)=0 then return null; end if;
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now()
    and (n.email_attempts>=6 or n.email_first_attempt_at<=now()-interval '23 hours');
  if found then
    update public.admin_notification_settings set last_error='Status pengiriman belum terkonfirmasi. Periksa riwayat pengiriman.'
      where only_row;
  end if;

  select n.email_batch into batch from public.admin_notifications n
    where n.email_status='sending' and n.email_due_at<=now() order by n.email_due_at,n.id limit 1;
  if batch is null then
    select n.id,case when n.email_order is not null then n.order_id else gen_random_uuid() end
      into target,batch
    from public.admin_notifications n where n.email_status='pending' and n.email_due_at<=now()
      and (n.kind='test' or (n.email_order is not null and settings.enabled and 'new_order'=any(settings.kinds)))
    order by n.email_due_at,n.id limit 1 for update;
    if target is null then return null; end if;
    update public.admin_notifications set email_status='sending',email_batch=batch,email_recipients=settings.recipients
      where id=target;
  end if;
  update public.admin_notifications set email_attempts=email_attempts+1,email_due_at=now()+interval '10 minutes',
    email_first_attempt_at=coalesce(email_first_attempt_at,now())
    where email_batch=batch and email_status='sending';
  return jsonb_build_object('batch',batch,'recipients',to_jsonb(settings.recipients),'items',(
    select jsonb_agg(jsonb_build_object('kind',n.kind,'title',n.title,'body',n.body,'link',n.link,'order',n.email_order) order by n.id)
    from public.admin_notifications n where n.email_batch=batch and n.email_status='sending'));
end $$;

commit;
