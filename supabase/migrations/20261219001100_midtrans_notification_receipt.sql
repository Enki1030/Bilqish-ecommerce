begin;

alter table public.payment_attempts add column last_verified_notification_at timestamptz;

create function public.apply_sandbox_payment_notification(
  external_id text, transaction_id text, observed_status text, verified_amount numeric
) returns text language plpgsql volatile security definer set search_path='' as $$
declare outcome text;
begin
  outcome:=public.apply_sandbox_payment(external_id,transaction_id,observed_status,verified_amount);
  update public.payment_attempts set last_verified_notification_at=clock_timestamp()
    where provider='midtrans' and environment='sandbox' and external_order_id=external_id;
  return outcome;
end $$;

revoke all on function public.apply_sandbox_payment_notification(text,text,text,numeric) from public,anon,authenticated;
grant execute on function public.apply_sandbox_payment_notification(text,text,text,numeric) to service_role;

commit;
