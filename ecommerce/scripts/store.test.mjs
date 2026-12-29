import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedArticles } from '../src/lib/relatedArticles.mjs';
import { httpsRedirect, securityHeaders } from '../src/lib/server/security.mjs';
import { contactChannel, marketplaceProductLink, whatsappUrl } from '../src/lib/store.mjs';

const site = 'https://ballqish.com';

test('related articles keep every article reachable even when one category fills the widget', () => {
  const articles = ['grosir', 'gaya-a', 'gaya-b', 'gaya-c', 'gaya-d'].map(slug => ({
    slug,
    category: slug === 'grosir' ? 'Grosir & Usaha' : 'Gaya & Tren',
  }));

  for (const [index, article] of articles.entries()) {
    const recommendations = relatedArticles(articles, article.slug);
    assert.equal(recommendations.length, 3);
    assert.equal(new Set(recommendations).size, 3);
    assert.ok(!recommendations.includes(article));
    assert.ok(recommendations.includes(articles[(index + 1) % articles.length]));
  }
  assert.deepEqual(relatedArticles(articles, 'gaya-d').map(article => article.slug),
    ['gaya-a', 'gaya-b', 'grosir']);
  assert.deepEqual(relatedArticles(articles.slice(0, 1), 'grosir'), []);
});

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
  assert.match(securityHeaders('/')['Content-Security-Policy'], /script-src [^;]*googletagmanager\.com.*connect-src [^;]*google-analytics\.com/);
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
