begin;

create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create schema if not exists ballqish_staging_private;
revoke all on schema ballqish_staging_private from public,anon,authenticated,service_role;

-- Use synchronous HTTP so the decrypted header never enters the pg_net request queue.
create or replace function ballqish_staging_private.reconcile_midtrans()
returns void language plpgsql security invoker set search_path='' as $$
declare
  worker_secret text;
  result extensions.http_response;
begin
  select decrypted_secret into strict worker_secret from vault.decrypted_secrets
    where name='ballqish_midtrans_staging_reconciliation';
  perform pg_catalog.set_config('http.curlopt_timeout_msec','55000',true);
  perform pg_catalog.set_config('http.curlopt_connecttimeout_msec','5000',true);
  begin
    select * into result from extensions.http((
      'POST',
      'https://cwwcatlrwhbrkufeascd.supabase.co/functions/v1/midtrans-sandbox-webhook/reconcile',
      array[extensions.http_header('Authorization','Bearer ' || worker_secret)],
      'application/json',
      '{}'
    )::extensions.http_request);
  exception when others then
    raise exception 'Staging Midtrans worker request failed';
  end;
  if result.status is distinct from 200 then
    raise exception 'Staging Midtrans worker HTTP status %',result.status;
  end if;
end $$;

revoke all on function ballqish_staging_private.reconcile_midtrans() from public,anon,authenticated,service_role;
select cron.schedule('ballqish-midtrans-sandbox-reconcile','* * * * *',
  'select ballqish_staging_private.reconcile_midtrans()');

commit;
