import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedArticles } from '../src/lib/relatedArticles.mjs';
import { httpsRedirect, securityHeaders } from '../src/lib/server/security.mjs';
import { contactChannel, marketplaceProductLink, whatsappUrl } from '../src/lib/store.mjs';

const site = 'https://ballqish.com';

test('only plain HTTP on the storefront domain is redirected, keeping path and query', () => {
  assert.equal(httpsRedirect(new URL('http://ballqish.com/login?redirect=%2Fblog'), null, site), 'https://ballqish.com/login?redirect=%2Fblog');
  assert.equal(httpsRedirect(new URL('http://ballqish.com/'), 'http', site), 'https://ballqish.com/');
  assert.equal(httpsRedirect(new URL('https://ballqish.com/'), 'http', site), null);
  assert.equal(httpsRedirect(new URL('http://ballqish.com/'), 'https', site), null);
  assert.equal(httpsRedirect(new URL('https://ballqish.com/'), null, site), null);
  assert.equal(httpsRedirect(new URL('http://localhost:4321/'), null, site), null);
  assert.equal(httpsRedirect(new URL('http://ballqish.com//evil.example/'), null, site), 'https://ballqish.com//evil.example/');
});

test('rendered pages enforce the content policy except while checkout loads Snap', () => {
  assert.match(securityHeaders('/login')['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.equal(securityHeaders('/checkout')['Content-Security-Policy'], undefined);
  assert.ok(securityHeaders('/checkout')['Content-Security-Policy-Report-Only']);
  assert.equal(securityHeaders('/')['X-Frame-Options'], 'DENY');
});

test('contact falls back to Instagram until a valid WhatsApp number is configured', () => {
  assert.equal(whatsappUrl('Halo', ''), null);
  assert.equal(whatsappUrl('Halo', '081234567890'), null);
  assert.equal(contactChannel('Halo', '').label, 'Instagram');
  assert.equal(contactChannel('Halo & apa', '6281200000000').url, 'https://wa.me/6281200000000?text=Halo%20%26%20apa');
});

test('marketplace links keep their product destination and require HTTPS', () => {
  const url = 'https://shopee.co.id/product/123/456';
  assert.deepEqual(marketplaceProductLink(url), { url, label: 'Beli di Shopee' });
  assert.equal(marketplaceProductLink('https://www.tokopedia.com/toko/sepatu').label, 'Beli di marketplace');
  assert.equal(marketplaceProductLink('https://shopee.co.id.example.com/product').label, 'Beli di marketplace');
  assert.equal(marketplaceProductLink('https://user@shopee.co.id/product'), null);
  assert.equal(marketplaceProductLink('javascript:alert(1)'), null);
  assert.equal(marketplaceProductLink(null), null);
});

test('related articles stay in the category and give every article an incoming link', () => {
  const articles = Array.from({ length: 12 }, (_, index) => ({ slug: 'a' + index, category: index % 3 ? 'Tips' : 'Gaya' }));
  const linked = new Set();
  for (const { slug, category } of articles) {
    const related = relatedArticles(articles, slug);
    assert.equal(related.length, 3);
    assert.ok(related.every(item => item.slug !== slug && item.category === category));
    related.forEach(item => linked.add(item.slug));
  }
  assert.equal(linked.size, articles.length);
  assert.deepEqual(relatedArticles([{ slug: 'satu', category: 'Tips' }], 'satu'), []);
});
