const escapeHtml = value => String(value).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const oneLine = value => String(value).replace(/[\r\n]+/g, ' ').trim();
const sections = [
  ['order_issue', 'Perlu diperiksa'],
  ['late_order', 'Menunggu lebih dari 24 jam'],
  ['new_order', 'Pesanan baru'],
  ['low_stock', 'Stok'],
  ['test', 'Percobaan'],
];

/** Menggabungkan beberapa notifikasi menjadi satu email agar kotak masuk admin tidak penuh. */
export function buildEmail(items, adminUrl) {
  const origin = new URL(adminUrl).origin;
  const single = items.length === 1;
  const paragraph = (row, withTitle) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${withTitle ? `<strong>${escapeHtml(row.title)}</strong><br>` : ''}${escapeHtml(row.body)}<br><a href="${escapeHtml(origin + row.link)}" style="color:#5a1a1c">Buka di admin</a></p>`;
  const subject = single ? oneLine(items[0].title) : `${items.length} notifikasi baru di toko Ballqish`;
  const groups = sections.map(([kind, label]) => [label, items.filter(item => item.kind === kind)]).filter(([, rows]) => rows.length);
  const html = `<!doctype html><html lang="id"><body style="margin:0;padding:24px;background:#f4efe6;font-family:Arial,sans-serif;color:#1a1512">
<div style="max-width:560px;margin:auto;background:#fff;padding:28px">
<h1 style="margin:0 0 20px;font-size:22px;line-height:1.3">${escapeHtml(subject)}</h1>
${single ? paragraph(items[0], false) : groups.map(([label, rows]) => `<h2 style="margin:24px 0 8px;font-size:16px">${escapeHtml(label)}</h2>
${rows.map(row => paragraph(row, true)).join('\n')}`).join('\n')}
<p style="margin:28px 0 0;padding-top:16px;border-top:1px solid #d8d3ca;font-size:14px;line-height:1.5;color:#5d554d">Email otomatis dari toko Ballqish. Penerima dan jenis notifikasi diatur di admin, menu Notifikasi.</p>
</div></body></html>`;
  const text = [subject, ...groups.flatMap(([label, rows]) => ['', label.toUpperCase(),
    ...rows.map(row => `- ${row.title}\n  ${row.body}\n  ${origin + row.link}`)]),
    '', 'Penerima dan jenis notifikasi diatur di admin, menu Notifikasi.'].join('\n');
  return { subject, html, text };
}

/** Hasil: { sent }, { failure, retry }, atau { unknown } bila tidak jelas apakah email sudah diterima penyedia. */
export async function sendEmail({ apiKey, from, batch, recipients, email, fetcher = fetch }) {
  let response;
  try {
    response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `ballqish-admin/${batch}` },
      body: JSON.stringify({ from, to: recipients, ...email }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { unknown: true };
  }
  if (response.ok) return { sent: true };
  const detail = await response.json().catch(() => null);
  // Kelompok ini sudah pernah diterima penyedia. Isinya bisa berbeda karena penerima diubah di antaranya.
  if (response.status === 409 && detail?.name === 'invalid_idempotent_request') return { sent: true };
  if (response.status === 409) return { unknown: true };
  const reasons = {
    401: 'API key Resend tidak valid.',
    403: 'Resend menolak pengirim atau penerima. Tanpa domain terverifikasi, email hanya bisa dikirim ke alamat pemilik akun Resend.',
    422: 'Resend menolak alamat email pengirim atau penerima.',
    429: 'Kuota atau batas kecepatan Resend tercapai.',
  };
  return {
    failure: reasons[response.status] ?? `Resend mengembalikan status ${response.status}.`,
    retry: response.status === 429 || response.status >= 500 || response.status === 401 || response.status === 403,
  };
}
