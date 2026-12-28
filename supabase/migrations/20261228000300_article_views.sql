begin;

-- Jumlah pembaca per hari. Dipisah dari tabel articles agar kunjungan tidak mengubah tanggal artikel
-- atau memenuhi riwayat admin. Tidak ada data pengunjung yang disimpan.
create table public.article_daily_views (
  article_id uuid not null references public.articles(id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Jakarta')::date,
  views integer not null default 1 check (views>0),
  primary key (article_id,day)
);
alter table public.article_daily_views enable row level security;
revoke all on public.article_daily_views from public,anon,authenticated;
grant select on public.article_daily_views to authenticated;
create policy article_daily_views_admin on public.article_daily_views for select to authenticated using ((select public.is_admin()));

create function public.record_article_view(target_slug text) returns void
language sql volatile security definer set search_path='' as $$
  insert into public.article_daily_views as v (article_id)
  select a.id from public.articles a where a.slug=target_slug and a.status='Published' and a.published_at<=now()
  on conflict (article_id,day) do update set views=v.views+1
$$;
revoke all on function public.record_article_view(text) from public,anon,authenticated;
grant execute on function public.record_article_view(text) to anon,authenticated;

create view public.article_view_totals with (security_invoker=true) as
  select v.article_id,sum(v.views)::bigint as total,
    coalesce(sum(v.views) filter (where v.day>(now() at time zone 'Asia/Jakarta')::date-30),0)::bigint as last_30_days
  from public.article_daily_views v group by v.article_id;
revoke all on public.article_view_totals from public,anon,authenticated;
grant select on public.article_view_totals to authenticated;

commit;
