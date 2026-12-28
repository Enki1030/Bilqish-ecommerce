begin;

-- PostgREST requires an explicit filter on updates to the singleton settings row.
create or replace function public.save_admin_notification_settings(new_recipients text[], new_enabled boolean, new_kinds text[]) returns void
language plpgsql volatile security definer set search_path='' as $$
declare cleaned text[];
begin
  if not public.is_admin() then raise exception 'Admin required' using errcode='42501'; end if;
  select coalesce(array_agg(distinct lower(trim(r)) order by lower(trim(r))),'{}') into cleaned
    from unnest(new_recipients) r where trim(r)<>'';
  if exists (select from unnest(cleaned) r where length(r)>254 or r !~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$') then
    raise exception 'Alamat email tidak valid' using errcode='22023';
  end if;
  if cardinality(cleaned)>5 then raise exception 'Maksimal 5 alamat email' using errcode='22023'; end if;
  if new_enabled and cardinality(cleaned)=0 then raise exception 'Isi alamat email terlebih dahulu' using errcode='22023'; end if;
  update public.admin_notification_settings set recipients=cleaned,enabled=coalesce(new_enabled,false),
    kinds=coalesce(new_kinds,'{}'),updated_at=now() where only_row;
end $$;

create or replace function public.claim_admin_notification_email() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare settings public.admin_notification_settings%rowtype; batch uuid;
begin
  select * into strict settings from public.admin_notification_settings for update;
  -- Jangan ulangi pengiriman yang penerimanya sudah diganti atau jenisnya dinonaktifkan.
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now()
    and exists (select from public.admin_notifications b where b.email_batch=n.email_batch and b.email_status='sending'
      and (b.email_recipients is distinct from settings.recipients
        or (b.kind<>'test' and not (settings.enabled and b.kind=any(settings.kinds)))));
  if cardinality(settings.recipients)=0 then return null; end if;
  update public.admin_notifications n set email_status='failed',
    resolved_at=case when n.kind='test' then now() else n.resolved_at end
  where n.email_status='sending' and n.email_due_at<=now() and n.email_attempts>=6;
  if found then
    update public.admin_notification_settings set last_error='Status pengiriman belum terkonfirmasi setelah enam percobaan.'
      where only_row;
  end if;
  select n.email_batch into batch from public.admin_notifications n
    where n.email_status='sending' and n.email_due_at<=now() order by n.email_due_at,n.id limit 1;
  if batch is null then
    batch := gen_random_uuid();
    update public.admin_notifications set email_status='sending',email_batch=batch,email_recipients=settings.recipients where id in (
      select n.id from public.admin_notifications n where n.email_status='pending' and n.email_due_at<=now()
        and (n.kind='test' or (settings.enabled and n.kind=any(settings.kinds)))
      order by n.id limit 50 for update);
    if not found then return null; end if;
  end if;
  update public.admin_notifications set email_attempts=email_attempts+1,email_due_at=now()+interval '10 minutes'
    where email_batch=batch and email_status='sending';
  return jsonb_build_object('batch',batch,'recipients',to_jsonb(settings.recipients),'items',(
    select jsonb_agg(jsonb_build_object('kind',n.kind,'title',n.title,'body',n.body,'link',n.link) order by n.id)
    from public.admin_notifications n where n.email_batch=batch and n.email_status='sending'));
end $$;

create or replace function public.finish_admin_notification_email(batch uuid, failure text default null, can_retry boolean default true)
returns void language plpgsql volatile security definer set search_path='' as $$
begin
  update public.admin_notifications n set
    email_status=case when failure is null then 'sent' when can_retry and n.email_attempts<6 then 'pending' else 'failed' end,
    email_sent_at=case when failure is null then now() end,
    email_batch=case when failure is null then n.email_batch end,
    email_recipients=null,
    email_due_at=now()+make_interval(mins=>least(60,5*(2^n.email_attempts)::integer)),
    resolved_at=case when n.kind='test' and (failure is null or not can_retry or n.email_attempts>=6) then now() else n.resolved_at end
  where n.email_batch=batch and n.email_status='sending';
  update public.admin_notification_settings set last_error=left(failure,300) where only_row;
end $$;

commit;
