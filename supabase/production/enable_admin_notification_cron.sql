-- Jalankan sekali setelah migrasi 20261228000200 dan Edge Function admin-notifications terpasang.
-- Sebelumnya simpan rahasia yang sama dengan ADMIN_NOTIFICATION_SECRET di Edge Function:
--   select vault.create_secret('ISI_RAHASIA_MINIMAL_32_KARAKTER','ballqish_admin_notification');
begin;

create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create schema if not exists ballqish_private;
revoke all on schema ballqish_private from public,anon,authenticated,service_role;

create or replace function ballqish_private.send_admin_notifications()
returns void language plpgsql security invoker set search_path='' as $$
declare
  worker_secret text;
  result extensions.http_response;
  problem text;
begin
  -- Sinkronisasi memakai transaksi cron terpisah agar Edge Function melihat antrean yang sudah tersimpan.
  if public.admin_notification_email_due() then
    begin
      select decrypted_secret into strict worker_secret from vault.decrypted_secrets where name='ballqish_admin_notification';
      perform pg_catalog.set_config('http.curlopt_timeout_msec','30000',true);
      perform pg_catalog.set_config('http.curlopt_connecttimeout_msec','5000',true);
      select * into result from extensions.http((
        'POST',
        'https://iajpmjeqgxouqltqrwgp.supabase.co/functions/v1/admin-notifications',
        array[extensions.http_header('Authorization','Bearer ' || worker_secret)],
        'application/json',
        '{}'
      )::extensions.http_request);
      -- Status 502 berarti Edge Function sudah mencatat alasan penolakan dari penyedia email.
      if result.status not in (200,502) then
        problem := case result.status when 401 then 'Rahasia di Vault berbeda dengan Edge Function.'
          when 404 then 'Edge Function admin-notifications belum terpasang.'
          when 503 then 'Edge Function belum dikonfigurasi. Periksa RESEND_API_KEY dan ADMIN_NOTIFICATION_SECRET.'
          else 'Edge Function mengembalikan status ' || result.status || '.' end;
      end if;
    exception
      when no_data_found then problem := 'Rahasia ballqish_admin_notification belum disimpan di Vault.';
      when others then problem := 'Edge Function tidak dapat dihubungi.';
    end;
  end if;
  update public.admin_notification_settings set last_checked_at=now(),last_error=coalesce(problem,last_error)
  where only_row and (problem is not null or last_checked_at is null or last_checked_at<=now()-interval '1 minute');
end $$;
revoke all on function ballqish_private.send_admin_notifications() from public,anon,authenticated,service_role;

select cron.schedule('ballqish-admin-notifications','*/5 * * * *',
  'select public.sync_admin_notifications()');

select cron.schedule('ballqish-admin-notification-email','10 seconds',
  'select ballqish_private.send_admin_notifications()');

commit;
