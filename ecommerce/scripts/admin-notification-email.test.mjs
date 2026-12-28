import assert from 'node:assert/strict';
import test from 'node:test';
import { buildEmail, sendEmail } from '../../supabase/functions/admin-notifications/email.mjs';

const admin = 'https://ballqish-admin.pages.dev/apa-saja';
const order = { kind: 'new_order', title: '[Simulasi] Pesanan baru #AB12CD34', body: '2 pasang, total Rp 134.000.', link: '/orders?tab=new' };
const stock = { kind: 'low_stock', title: 'Stok habis: <b>G80</b> & "T02"', body: 'Tidak ada pasang tersisa.', link: '/products' };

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
