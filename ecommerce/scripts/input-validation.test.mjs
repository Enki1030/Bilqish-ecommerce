import assert from 'node:assert/strict';
import test from 'node:test';
import { articleImageUrl, sanitizeArticleHtml, storefrontOrigin, storefrontPath } from '../src/lib/sanitizeArticle.ts';
import { readBoundedBody } from '../src/lib/server/request-body.mjs';
import { isWhatsAppNumber } from '../src/lib/whatsapp.mjs';

test('editorial formatting and legitimate links survive sanitization', () => {
  const html = sanitizeArticleHtml('<p id="layout" class="note"><strong>Panduan</strong> <a target="_blank" href="https://example.org/guide">Baca</a></p>');
  assert.match(html, /<strong>Panduan<\/strong>/);
  assert.match(html, /href="https:\/\/example.org\/guide"/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /id=/);
  assert.match(sanitizeArticleHtml('<img src="/shoes.webp" alt="Sepatu" />'), /src="\/shoes.webp"/);
  assert.doesNotMatch(sanitizeArticleHtml('<img src="ftp://example.org/shoes.webp" />'), /src=/);
});

test('public media and origin helpers enforce the intended URL shape', () => {
  assert.equal(articleImageUrl('https://example.org/shoes.webp'), 'https://example.org/shoes.webp');
  assert.equal(articleImageUrl('//example.org/shoes.webp'), undefined);
  assert.equal(articleImageUrl('https://user@example.org/shoes.webp'), undefined);
  assert.equal(storefrontOrigin('https://shop.example.org'), 'https://shop.example.org');
  assert.equal(storefrontOrigin('https://shop.example.org/blog'), undefined);
  assert.equal(storefrontOrigin('http://shop.example.org', true), undefined);
  assert.equal(storefrontOrigin('http://127.0.0.1:4216', true), 'http://127.0.0.1:4216');
  assert.equal(storefrontPath('blog', 'Panduan / sepatu'), '/blog/Panduan%20%2F%20sepatu');
});

test('request limit counts encoded bytes and cancels an oversized stream', async () => {
  assert.equal(await readBoundedBody(new Request('https://example.org/', { method: 'POST', body: 'abé' }), 4), 'abé');
  let canceled = false;
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(3)); },
    cancel() { canceled = true; },
  });
  const request = new Request('https://example.org/', { method: 'POST', body: stream, duplex: 'half' });
  assert.equal(await readBoundedBody(request, 4), null);
  assert.equal(canceled, true);
});
test('checkout WhatsApp numbers require 08 followed by 9 or 10 digits', () => {
  for (const valid of ['08123456789', '081234567890']) assert.equal(isWhatsAppNumber(valid), true);
  for (const invalid of ['0812345678', '0812345678901', '62123456789', '+628123456789', '08 123456789', '08123456789\n']) {
    assert.equal(isWhatsAppNumber(invalid), false);
  }
});
