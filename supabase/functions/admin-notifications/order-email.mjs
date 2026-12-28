const htmlEscape = value => String(value).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
const rupiah = value => 'Rp ' + new Intl.NumberFormat('id-ID').format(Number(value));
const dateFormat = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function buildOrderEmail(order, adminUrl) {
  const href = new URL('/orders', adminUrl);
  href.searchParams.set('order', order.id);
  const code = '#' + order.id.slice(0, 8).toUpperCase();
  const subject = `${order.simulation ? '[Simulasi] ' : ''}Pesanan baru ${code}`;
  const paidAt = dateFormat.format(new Date(order.paid_at)) + ' WIB';
  const destination = order.destination || 'Lihat alamat di admin';
  const shipping = 'J&T Express' + (order.service ? ' · ' + order.service : '');
  const rows = order.items.map(item => ({
    name: item.sku && !item.name.toUpperCase().includes(item.sku.toUpperCase()) ? `${item.sku} · ${item.name}` : item.name,
    details: [`EU ${item.size}`, item.outsole && `Outsole ${item.outsole}`, item.insole && `Insole ${item.insole}`].filter(Boolean).join(' · '),
    quantity: `${item.quantity} pasang`,
    price: rupiah(item.price),
    sum: rupiah(item.price * item.quantity),
  }));
  const totals = [
    ['Subtotal barang', rupiah(order.subtotal)],
    ['Ongkos kirim', rupiah(order.shipping_cost)],
    ['Total dibayar', rupiah(order.total)],
  ];
  const dim = 'color:#5e626c;font-size:13px';
  const line = 'border-bottom:1px solid #e7e9ee';
  const link = `<a class="cta" href="${htmlEscape(href.href)}" style="display:inline-block;background:#2850bf;color:#fff;padding:13px 22px;border-radius:8px;font-weight:bold;text-decoration:none;text-align:center">Buka pesanan di admin</a>`;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
@media only screen and (max-width:600px) {
  .shell { padding-left:20px !important; padding-right:20px !important; }
  .desktop-only { display:none !important; }
  .mobile-only { display:block !important; }
  .summary-col { display:block !important; width:100% !important; }
  .totals { margin-top:20px !important; }
  .cta { display:block !important; }
}
</style></head>
<body style="margin:0;color:#1d1d1f;font:14px/1.45 Arial,sans-serif">
<div class="shell" style="padding:20px 26px 24px">
<div style="padding-bottom:10px;${line};font-size:16px;font-weight:bold">ballqish</div>
<h1 style="font-size:28px;margin:16px 0 4px">Pesanan baru</h1>
<p style="margin:0;${dim}">${htmlEscape(code)} · ${htmlEscape(paidAt)}</p>
<p style="margin:10px 0 16px;padding-bottom:14px;${line};${dim}"><strong style="color:#237648">Lunas</strong>${order.simulation ? ' &nbsp;·&nbsp; Simulasi' : ''}</p>
<table aria-label="Barang dipesan" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
<thead><tr>
  <th align="left" style="padding-bottom:9px;${line};font-size:16px">Barang dipesan</th>
  <th class="desktop-only" width="14%" align="left" style="padding-bottom:9px;${line};${dim}">Jumlah</th>
  <th class="desktop-only" width="16%" align="right" style="padding-bottom:9px;${line};${dim}">Harga satuan</th>
  <th width="24%" align="right" style="padding-bottom:9px;${line};${dim}"><span class="desktop-only">Subtotal</span></th>
</tr></thead><tbody>${rows.map(row => `<tr>
  <td valign="top" style="padding:10px 10px 10px 0;${line}"><strong>${htmlEscape(row.name)}</strong><br><span style="${dim}">${htmlEscape(row.details)}</span>
  <span class="mobile-only" style="display:none;mso-hide:all;${dim}">${htmlEscape(row.quantity)} × ${htmlEscape(row.price)}</span></td>
  <td class="desktop-only" valign="top" style="padding:10px 0;${line}">${htmlEscape(row.quantity)}</td>
  <td class="desktop-only" align="right" valign="top" style="padding:10px 0;${line};white-space:nowrap">${htmlEscape(row.price)}</td>
  <td align="right" valign="top" style="padding:10px 0;${line};white-space:nowrap"><strong>${htmlEscape(row.sum)}</strong></td>
</tr>`).join('')}</tbody></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:17px"><tr>
  <td class="summary-col" valign="top" width="60%"><strong style="${dim}">Tujuan kirim</strong><br>
    <strong style="font-size:16px">${htmlEscape(destination)}</strong><br><span style="${dim}">${htmlEscape(shipping)}</span>
  </td>
  <td class="summary-col" valign="top" width="40%"><table class="totals" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">
  ${totals.map(([label, amount], i) => i === totals.length - 1
    ? `<tr><th align="left" style="border-top:1px solid #e7e9ee;padding:7px 0">${label}</th><td align="right" style="border-top:1px solid #e7e9ee;padding:7px 0;font-size:19px"><strong>${amount}</strong></td></tr>`
    : `<tr><th align="left" style="padding-bottom:6px;font-weight:normal;${dim}">${label}</th><td align="right" style="padding-bottom:6px">${amount}</td></tr>`).join('')}
  </table></td>
</tr></table>
<p style="margin:19px 0 0">${link}</p>
</div></body></html>`;
  const text = [subject, paidAt, 'Lunas', '', 'Barang dipesan',
    ...rows.flatMap(row => [row.name, `${row.details} · ${row.quantity} × ${row.price} = ${row.sum}`]),
    '', `Tujuan kirim · ${destination}`, shipping, '',
    ...totals.map(([label, amount]) => `${label} · ${amount}`), '', `Buka pesanan di admin · ${href.href}`].join('\n');
  return { subject, html, text };
}
