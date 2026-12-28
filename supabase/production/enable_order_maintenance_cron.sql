-- Wajib selama checkout aktif. Jalankan sekali setelah migrasi 20261228000100.
-- Melepas stok pesanan yang ditinggalkan setiap 5 menit.
begin;
create extension if not exists pg_cron;
select cron.schedule('ballqish-order-maintenance','*/5 * * * *',
  'select public.release_expired_orders()');
commit;
