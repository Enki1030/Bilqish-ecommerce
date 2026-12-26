-- Jalankan sekali di SQL Editor sebelum checkout dibuka, setelah migrasi 20261226000100.
-- Melepas stok pesanan yang tidak dibayar, dan mengembalikan stok pesanan simulasi setelah 24 jam.
begin;
create extension if not exists pg_cron;
select cron.schedule('ballqish-order-maintenance','*/5 * * * *',
  'select public.release_expired_orders(), public.return_simulated_stock()');
commit;
