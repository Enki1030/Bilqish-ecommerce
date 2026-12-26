-- Opsional. Jalankan setelah migrasi 20261226000100.
-- Melepas reservasi kedaluwarsa yang memenuhi aturan checkout.
begin;
create extension if not exists pg_cron;
select cron.schedule('ballqish-order-maintenance','*/5 * * * *',
  'select public.release_expired_orders()');
commit;
