begin;

alter table public.products add column marketplace_url text
  check (marketplace_url is null or (
    char_length(marketplace_url) <= 2048
    and marketplace_url ~ '^https://[^/[:space:]@?#]+([/?#][^[:space:]]*)?$'
    and strpos(marketplace_url, chr(92)) = 0
  ));

grant select(marketplace_url) on public.products to anon, authenticated;

create function public.save_admin_product_with_marketplace(
  target uuid, fields jsonb, size_balances jsonb, marketplace_link text
) returns uuid language plpgsql volatile security definer set search_path='' as $$
declare product_id uuid;
begin
  product_id := public.save_admin_product(target, fields, size_balances);
  update public.products set marketplace_url = nullif(trim(marketplace_link), '')
    where id = product_id and marketplace_url is distinct from nullif(trim(marketplace_link), '');
  return product_id;
end $$;

revoke all on function public.save_admin_product_with_marketplace(uuid,jsonb,jsonb,text) from public, anon, authenticated;
grant execute on function public.save_admin_product_with_marketplace(uuid,jsonb,jsonb,text) to authenticated;

commit;
