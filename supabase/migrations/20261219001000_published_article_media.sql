begin;

create function public.is_published_article_media(object_path text)
returns boolean language sql stable security invoker set search_path='' as $$
  select object_path ~ '^blog/[0-9a-f-]{36}\.webp$' and exists (
    select from public.articles a
    cross join lateral (
      select 'https://cwwcatlrwhbrkufeascd.supabase.co/functions/v1/article-media/' || object_path as url
    ) media
    where a.status='Published' and a.published_at<=now()
      and (a.cover_image=media.url or strpos(a.content,'src="' || media.url || '"')>0)
  )
$$;
revoke all on function public.is_published_article_media(text) from public,anon,authenticated;
grant execute on function public.is_published_article_media(text) to anon,authenticated;

commit;
