// Satu-satunya tempat untuk kontak dan kanal penjualan Ballqish.
export const store = {
  name: 'Ballqish',
  description: 'Produsen sepatu pantofel pria dari Desa Sruni, Gedangan, Sidoarjo. Bahan kulit sintetis PU, melayani eceran dan grosir mulai 12 pasang.',
  address: { street: 'Desa Sruni, Kecamatan Gedangan', city: 'Kabupaten Sidoarjo', region: 'Jawa Timur', postalCode: '61254' },
  hours: '08.00–16.00 WIB',
  instagram: 'https://www.instagram.com/pantofelballqish/',
  tiktok: 'https://www.tiktok.com/@ballqish.id',
  // Ganti dengan alamat langsung toko (shopee.co.id/nama-toko) setelah diterima dari mitra.
  shopee: 'https://shopee.co.id/search?keyword=ballqish%20shoes',
  // Kosong = semua tombol WhatsApp disembunyikan. Isi dengan format 628xxxxxxxxxx setelah nomor diaktifkan mitra.
  whatsapp: '',
};

export const b2bMinimum = 12;

export function whatsappUrl(message, number = store.whatsapp) {
  return /^628\d{8,11}$/.test(number) ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : null;
}

/** WhatsApp bila nomornya aktif, selain itu Instagram. */
export function contactChannel(message, number = store.whatsapp) {
  const url = whatsappUrl(message, number);
  return url ? { label: 'WhatsApp', url } : { label: 'Instagram', url: store.instagram };
}
