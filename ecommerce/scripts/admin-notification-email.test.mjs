import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEmail, sendEmail } from '../../supabase/functions/admin-notifications/email.mjs';
import { buildOrderEmail } from '../../supabase/functions/admin-notifications/order-email.mjs';

const admin = 'https://ballqish-admin.pages.dev/apa-saja';
const order = { kind: 'new_order', title: '[Simulasi] Pesanan baru #AB12CD34', body: '2 pasang, total Rp 134.000.', link: '/orders?tab=new' };
const stock = { kind: 'low_stock', title: 'Stok habis: <b>G80</b> & "T02"', body: 'Tidak ada pasang tersisa.', link: '/products' };

const sale = {
  id: '4c97c31a-5231-4e54-a47d-76325b3944ce', simulation: true, paid_at: '2026-12-28T09:38:00Z',
  destination: 'Wonokromo, Surabaya', service: 'EZ', subtotal: 375000, shipping_cost: 16000, total: 391000,
  items: [{ sku: 'T02', name: 'T02 Hitam', size: '42', quantity: 2, price: 125000, outsole: 'karet' },
    { sku: 'G60', name: '<b>Hitam</b>', size: '40', quantity: 1, price: 125000 }],
};

test('one order email includes every item, prices, destination and a link to that order', () => {
  const email = buildOrderEmail(sale, admin);
  assert.equal(email.subject, '[Simulasi] Pesanan baru #4C97C31A');
  assert.match(email.text, /T02 Hitam/);
  assert.match(email.text, /G60 · <b>Hitam<\/b>/);
  assert.match(email.text, /2 pasang × Rp 125\.000 = Rp 250\.000/);
  assert.match(email.text, /Wonokromo, Surabaya/);
  assert.match(email.text, /Total dibayar · Rp 391\.000/);
  assert.ok(email.html.includes('&#60;b&#62;Hitam&#60;/b&#62;'));
  assert.ok(!email.html.includes('<b>Hitam</b>'));
  assert.ok(email.html.includes(`/orders?order=${sale.id}`));
});

test('a single notification becomes the subject and links to the admin', () => {
  const email = buildEmail([order], admin);
  assert.equal(email.subject, order.title);
  assert.ok(email.html.includes('href="https://ballqish-admin.pages.dev/orders?tab=new"'));
  assert.ok(email.text.includes('https://ballqish-admin.pages.dev/orders?tab=new'));
});

test('several notifications are grouped, escaped and kept on one subject line', () => {
  const email = buildEmail([stock, order, { ...order, kind: 'order_issue', title: 'Baris\r\nBcc: x@y.co' }], admin);
  assert.equal(email.subject, '3 notifikasi baru di toko Ballqish');
  assert.ok(!email.html.includes('<b>G80</b>') && email.html.includes('&#60;b&#62;G80'));
  assert.ok(email.html.indexOf('Perlu diperiksa') < email.html.indexOf('Pesanan baru') && email.html.indexOf('Pesanan baru') < email.html.indexOf('Stok habis'));
  assert.ok(!/[\r\n]/.test(buildEmail([{ ...order, title: 'Baris\r\nBcc: x@y.co' }], admin).subject));
});

const send = fetcher => sendEmail({ apiKey: 'kunci', from: 'Ballqish <a@b.co>', batch: 'nomor-1', recipients: ['admin@example.test'],
  email: buildEmail([order], admin), fetcher });
const respond = (status, body = {}) => async () => Response.json(body, { status });

test('email is sent once per batch and provider failures are classified', async () => {
  let request;
  assert.deepEqual(await send(async (url, options) => { request = { url, ...options }; return Response.json({ id: '1' }); }), { sent: true });
  assert.equal(request.url, 'https://api.resend.com/emails');
  assert.equal(request.headers['Idempotency-Key'], 'ballqish-admin/nomor-1');
  assert.deepEqual(JSON.parse(request.body).to, ['admin@example.test']);
  assert.deepEqual(await send(async () => { throw new TypeError('network'); }), { unknown: true });
  const conflict = await send(respond(409, { name: 'invalid_idempotent_request' }));
  assert.match(conflict.failure, /perubahan isi/);
  assert.equal(conflict.retry, false);
  assert.deepEqual(await send(respond(409, { name: 'concurrent_idempotent_requests' })), { unknown: true });
  assert.equal((await send(respond(429))).retry, true);
  assert.equal((await send(respond(500))).retry, true);
  assert.equal((await send(respond(422))).retry, false);
  assert.match((await send(respond(403))).failure, /pemilik akun Resend/);
});
