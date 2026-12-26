import type { APIRoute } from 'astro';
import { collections } from '../lib/catalog';
import { siteOrigin } from '../lib/site';
import { storefrontPath } from '../lib/sanitizeArticle';
import { supabase } from '../lib/supabase';

const escapeXml = (value: string) => value.replace(/[<>&'"]/g, char => `&#${char.charCodeAt(0)};`);

export const GET: APIRoute = async () => {
  const [products, articles] = await Promise.all([
    supabase.from('products').select('id').order('created_at', { ascending: false }).limit(5000),
    supabase.from('articles').select('slug,updated_at').eq('status', 'Published').limit(5000),
  ]);
  // Sitemap yang kosong sebagian membuat halaman tampak dihapus, jadi minta crawler mencoba lagi.
  if (products.error || articles.error) return new Response('Sitemap sementara tidak tersedia.', { status: 503, headers: { 'Retry-After': '600' } });
  const urls: { path: string; modified?: string }[] = [
    { path: '/' }, { path: '/grosir' }, ...Object.keys(collections).map(slug => ({ path: `/koleksi/${slug}` })), { path: '/blog' }, { path: '/syarat-ketentuan' }, { path: '/kebijakan-privasi' },
    ...products.data.map(({ id }) => ({ path: storefrontPath('product', id) })),
    ...articles.data.map(({ slug, updated_at }) => ({ path: storefrontPath('blog', slug), modified: updated_at })),
  ];
  const body = urls.map(({ path, modified }) =>
    `<url><loc>${escapeXml(siteOrigin + path)}</loc>${modified ? `<lastmod>${escapeXml(modified)}</lastmod>` : ''}</url>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
