# Pembaruan 26 Desember 2026

Catatan ini menjelaskan perubahan setelah commit `c8398cd`: apa yang berubah, alasannya, dan apa yang masih harus dilakukan tim. Panduan konfigurasi lengkap ada di [README utama](../../README.md).

## Yang harus dilakukan tim

Kode dapat di-deploy lebih dulu, tetapi beberapa fitur baru aktif setelah langkah ini selesai.

| Langkah | Di mana | Jika belum dilakukan |
|---|---|---|
| Jalankan `supabase/migrations/20261226000100_admin_safety_and_data_limits.sql`, di staging lebih dulu | Supabase SQL Editor | Riwayat perubahan, hapus akun, batas data, dan penanda pesanan simulasi belum berfungsi |
| Jalankan `supabase/production/enable_order_maintenance_cron.sql` | Supabase SQL Editor | Stok pesanan yang ditinggalkan dan pesanan simulasi tidak kembali otomatis. Wajib sebelum checkout dibuka |
| Isi variabel checkout Sandbox | Cloudflare Workers | Toko tetap tampil sebagai katalog, pembelian lewat Shopee |
| Atur SMTP | Supabase Auth | Email lupa kata sandi dan konfirmasi akun tidak sampai ke pelanggan |
| Aktifkan **Always Use HTTPS** | Cloudflare | File statis masih bisa dibuka lewat HTTP |
| Pasang verifikasi dua langkah | Admin, menu **Keamanan** | Akun admin hanya dilindungi kata sandi |
| Ganti foto produk G21 | Admin, menu Produk | Foto yang tampil bukan foto sepatu |

## 1. Layar atas kosong saat menggulir

**Penyebab:** dua foto di bagian "Dua Siluet" berukuran 14.352 × 11.400 piksel. Browser perlu sekitar 624 MB memori untuk tiap foto dan memprosesnya ulang setiap kali dilewati. Build Cloudflare tidak mengecilkan gambar karena memakai `imageService: 'passthrough'`.

**Perbaikan:** halaman utama memakai versi WebP selebar 1280 piksel. Unduhan kedua foto turun dari 15,4 MB menjadi 0,115 MB. File PNG asli tetap disimpan di `src/assets`, tetapi tidak dipakai.

**Untuk selanjutnya:** kecilkan gambar sebelum dimasukkan ke `src/assets`. Lebar 1280 piksel cukup untuk sebagian besar bagian halaman.

## 2. Mode toko dan pembayaran

Pembayaran selama program pengabdian masyarakat hanya memakai Midtrans Sandbox. Toko memilih tampilannya sendiri dari konfigurasi:

| Kondisi | Tampilan |
|---|---|
| Checkout belum dikonfigurasi | Mode katalog: keranjang disembunyikan, tombol utama menuju Shopee |
| Checkout memakai Midtrans Sandbox | Keranjang dan checkout aktif dengan keterangan simulasi, tombol Shopee tetap ada |

- Penentunya ada di `ecommerce/src/lib/server/store-mode.ts`.
- Kontak, media sosial, alamat Shopee, dan minimal grosir ada di `ecommerce/src/lib/store.mjs`.
- Nomor WhatsApp sengaja kosong. Tombolnya muncul setelah nomor diisi. Sementara itu kontak diarahkan ke Instagram.
- Nama dan nomor penerima di checkout mengikuti alamat yang dipilih, sama dengan data yang disimpan di pesanan.

## 3. Isi dan klaim produk

- Bahan ditulis sebagai kulit sintetis PU di semua halaman.
- Minimal grosir 12 pasang di halaman produk, keranjang, dan server.
- Klaim yang tidak sesuai atau belum bisa dibuktikan dihapus, misalnya lokasi di Milan, kulit sapi, dan jumlah proses pembuatan.

## 4. Tampilan dan kemudahan pakai

- Pencarian sepatu berfungsi di desktop dan ponsel.
- Lupa kata sandi tersedia di halaman masuk, dan pesan kesalahan memakai bahasa Indonesia.
- Tautan menu dan footer berfungsi dari semua halaman.
- Halaman baru: Kebijakan Privasi, Syarat & Ketentuan, 404, dan bagian Tentang Kami.
- Kartu produk memakai tautan biasa, sehingga bisa dibuka dengan keyboard dan di tab baru.

## 5. SEO

- Halaman baru: `/grosir`, `/koleksi/tanpa-tali`, dan `/koleksi/bertali`.
- Halaman produk punya judul deskriptif, tabel detail, jejak halaman, dan produk terkait.
- Artikel terhubung ke koleksi dan halaman grosir. Gambar tanpa teks alternatif memakai judul artikel.
- `sitemap.xml`, `robots.txt`, URL kanonis, gambar pratinjau, dan data terstruktur ditambahkan.

Berikutnya: daftarkan situs di Google Search Console, kirim sitemap, buat Google Business Profile, dan pasang tautan situs di Instagram serta TikTok.

## 6. Keamanan

- Halaman mengirim header keamanan dan mengalihkan HTTP ke HTTPS lewat `ecommerce/src/middleware.ts`.
- Content Security Policy diterapkan di toko dan admin. Jika menambahkan layanan pihak ketiga, tambahkan domainnya di `ecommerce/src/lib/server/security.mjs` atau `admin-dashboard/public/_headers`.
- Admin mendukung verifikasi dua langkah. Setelah dipasang, database menolak sesi admin yang belum melewati langkah kedua.

## 7. Admin dan database

- Notifikasi memuat pesanan baru, pesanan yang menunggu lebih dari 24 jam, dan stok menipis. Kegagalan memuat data kini terlihat.
- Menu **Keamanan** menampilkan riwayat perubahan produk, stok, pesanan, artikel, dan akses admin. Data pribadi pelanggan tidak disalin ke riwayat.
- Pesanan Sandbox diberi label **Simulasi** dan tidak dihitung dalam laporan penjualan.
- Stok pesanan yang tidak dibayar dilepas 15 menit setelah batas waktunya. Stok pesanan simulasi yang lunas kembali setelah 24 jam.
- Isian alamat dan keranjang dibatasi panjang dan jumlahnya.
- Pelanggan dapat menghapus akun dari halaman Kebijakan Privasi. Riwayat pesanan tetap ada tanpa data pribadi.

## Pengujian

| Pengujian | Hasil |
|---|---|
| Tes toko (`node --test scripts/*.test.mjs`) | 19 lolos |
| Tes database (`supabase/tests/run-local.mjs`) | 18 kelompok lolos |
| Tes konkurensi (`supabase/tests/run-concurrency.mjs`) | Lolos di PostgreSQL 19 |
| Build toko untuk Cloudflare dan build admin | Berhasil |
| Alur checkout sampai lunas | Berhasil dengan Midtrans, RajaOngkir, dan Supabase tiruan |

**Belum diuji:** checkout dengan kunci Midtrans Sandbox asli, migrasi pada database Supabase, dan admin dengan akun sungguhan.

## Ditunda

- Kontras warna dan ukuran teks kecil.
- Nama produk yang lebih jelas daripada kode model.
- Pembaruan dependensi dan tes otomatis di GitHub.
- Tautan artikel di admin yang masih menuju domain lama.
- Foto utama dan foto produk asli, alamat langsung toko Shopee, serta nomor WhatsApp dari mitra.
- Keaslian testimoni di halaman utama perlu dikonfirmasi ke mitra.
- Pembayaran produksi, dibahas setelah program selesai.
