# Ballqish

Ballqish adalah produsen sepatu pantofel handmade dari Desa Sruni, Kecamatan Gedangan, Sidoarjo. Repositori ini berisi dua aplikasi web untuk penjualan eceran dan grosir:

- `ecommerce`: storefront untuk pelanggan.
- `admin-dashboard`: dashboard untuk admin toko.

Keduanya memakai Supabase sebagai backend. Tidak ada server Node atau API sendiri yang berjalan di produksi.

Perubahan terbaru dan langkah yang perlu dilakukan tim ada di [catatan pembaruan 26 Desember 2026](docs/pembaruan-2026-12-26/README.md).

## Daftar isi

Dokumentasi ini mencakup:

- [Ringkasan proyek](#ringkasan-proyek)
- [Fitur utama](#fitur-utama)
- [Teknologi yang dipakai](#teknologi-yang-dipakai)
- [Struktur repositori](#struktur-repositori)
- [Arsitektur aplikasi](#arsitektur-aplikasi)
- [Menjalankan di lokal](#menjalankan-di-lokal)
- [Konfigurasi Supabase](#konfigurasi-supabase)
- [Deploy ke Cloudflare Pages](#deploy-ke-cloudflare-pages)
- [Alur data](#alur-data)
- [Keamanan](#keamanan)
- [Catatan pengembangan](#catatan-pengembangan)
- [Kontribusi](#kontribusi)

## Ringkasan proyek

Storefront menampilkan katalog, detail produk, blog, cart, wishlist, alamat pengiriman, checkout, dan riwayat pesanan. Admin mengelola produk, stok, pesanan, artikel, dan ringkasan penjualan.

Ballqish-staging mendukung uji checkout QRIS melalui Midtrans Sandbox. Checkout pada Ballqish-project dinonaktifkan selama keputusan pembayaran produksi masih terbuka.

### Mode katalog

Pembeli bisa memakai keranjang dan buku alamat dari storefront. Checkout QRIS memakai Midtrans Sandbox pada host yang diizinkan. Admin dapat memasukkan satu URL marketplace opsional untuk setiap produk. Tombol marketplace hanya muncul pada produk yang sudah memiliki tautan.

Kontak, media sosial, dan alamat Shopee diatur di `ecommerce/src/lib/store.mjs`. Isi `whatsapp` dengan format `628xxxxxxxxxx` setelah nomornya aktif. Selama kosong, tombol WhatsApp disembunyikan dan kontak diarahkan ke Instagram.

## Fitur utama

### Storefront

Storefront mencakup:

- Katalog produk dari Supabase, termasuk produk yang mendukung business-to-business (B2B).
- Detail produk dengan galeri, ukuran, outsole, dan opsi insole untuk B2B.
- Mode eceran dan B2B dengan minimum 10 pasang.
- Cart dan wishlist yang tersimpan di localStorage dan disinkronkan ke Supabase untuk pengguna login.
- Login dan registrasi dengan Supabase Auth, termasuk OAuth.
- Alamat pengiriman dengan peta Leaflet dan pencarian lokasi Nominatim.
- Checkout dengan validasi harga dan pembuatan pesanan melalui RPC server-side.
- Riwayat pesanan pelanggan.
- Blog dan artikel yang datanya disimpan di Supabase.

### Admin dashboard

Admin dashboard mencakup:

- Login khusus admin dengan verifikasi RPC `is_admin()` dan Row Level Security (RLS).
- Ringkasan omzet, pesanan, produk, dan ekspor laporan Excel (XLSX).
- Create, read, update, delete (CRUD) produk, stok, harga pokok penjualan (HPP), berat, status, search engine optimization (SEO), B2B, opsi insole dan outsole, serta upload gambar.
- Pengelolaan pesanan dan status pengiriman.
- Editor artikel dengan Tiptap.
- Notifikasi pesanan dan stok di dashboard serta lewat email.
- Layout admin yang menyesuaikan layar ponsel.

## Teknologi yang dipakai

| Bagian | Teknologi |
|---|---|
| Storefront | Astro 7, Tailwind CSS 4, TypeScript, JavaScript, Supabase JS, Leaflet |
| Admin | React 19, Vite 8, TypeScript, Tailwind CSS 4, React Router 7, Tiptap, xlsx, Supabase JS |
| Backend | Supabase Postgres, Auth, Storage, PostgREST, RPC PL/pgSQL |
| Hosting | Cloudflare Pages |
| Build tools | npm, Astro CLI, Vite, Sharp |
| Runtime | Node.js 22.12 atau lebih baru |

### Alasan pemilihan stack

Astro dipakai untuk storefront karena sebagian besar halaman berisi konten: katalog, detail produk, dan artikel. Astro menghasilkan HTML statis saat build, sehingga halaman bisa dibaca mesin pencari tanpa menjalankan JavaScript dan ukuran JavaScript yang dikirim lebih kecil.

React dipakai untuk admin karena dashboard berisi banyak tabel, form, modal, filter, dan editor artikel. Pola single page application (SPA) React lebih sesuai untuk layar yang penuh state seperti ini.

Supabase menghilangkan kebutuhan server API sendiri. Database, autentikasi, penyimpanan file, REST API, dan fungsi server-side tersedia langsung dari Supabase.

Cloudflare Pages menyajikan hasil build statis. Cloudflare tidak menjalankan backend aplikasi ini.

## Struktur repositori

```text
.
├── ecommerce/
│   └── src/
│       ├── components/
│       ├── layouts/
│       ├── lib/
│       └── pages/
├── admin-dashboard/
│   └── src/
│       ├── components/
│       ├── lib/
│       └── pages/
├── sql/                  # Migrasi lokal, tidak di-commit
└── README.md
```

Folder `sql/` berisi migrasi dan catatan database. Folder ini sengaja tidak disimpan di Git. File dokumentasi internal lain juga tidak di-commit; hanya README yang disimpan.

## Arsitektur aplikasi

```text
Browser
├── Storefront Astro ────── Cloudflare Pages
├── Admin React ─────────── Cloudflare Pages
└── Supabase JS ─────────── Supabase
                            ├── PostgreSQL
                            ├── Auth
                            ├── Storage
                            └── RPC PL/pgSQL
```

Cloudflare Pages hanya menyajikan file HTML, CSS, dan JavaScript. Backend berjalan di Supabase. Browser memanggil Supabase untuk login, mengambil data produk, menyimpan cart, membuat pesanan, dan mengunggah gambar.

Tidak ada Nginx karena tidak ada server aplikasi sendiri. Cloudflare menangani HTTPS, content delivery network (CDN), dan cache untuk file statis.

Storefront lokal membaca katalog dan artikel saat halaman diminta. Build statis untuk Cloudflare Pages membuat halaman dari data saat build. Gunakan mode server atau Cloudflare Workers jika perubahan katalog harus terlihat tanpa build ulang.

## Menjalankan di lokal

### Prasyarat

Siapkan perangkat dan akses berikut:

- Node.js 22.12 atau lebih baru.
- npm.
- Proyek Supabase yang sudah dikonfigurasi.
- Akses ke file migrasi SQL lokal.
- Akun Cloudflare Pages jika ingin melakukan deploy.

### Storefront

```bash
cd ecommerce
npm install
```

Buat file `.env` di folder `ecommerce`:

```dotenv
PUBLIC_SUPABASE_URL=https://supabase_project_ref.supabase.co
PUBLIC_SUPABASE_ANON_KEY=supabase_anon_key
```

Jalankan development server:

```bash
npm run dev
```

Buka alamat yang tampil di terminal. Astro biasanya memakai `http://localhost:4321`.

### Admin dashboard

```bash
cd admin-dashboard
npm install
```

Buat file `.env` di folder `admin-dashboard`:

```dotenv
VITE_SUPABASE_URL=https://supabase_project_ref.supabase.co
VITE_SUPABASE_ANON_KEY=supabase_anon_key
```

Jalankan development server:

```bash
npm run dev
```

Buka alamat yang tampil di terminal. Vite biasanya memakai `http://localhost:5173`.

Jangan memakai `service_role` key di file `.env` frontend. Key tersebut hanya boleh dipakai di server dan tidak boleh masuk ke bundle browser.

## Perintah

Gunakan perintah berikut dari folder aplikasi yang sesuai:

| Folder | Perintah | Fungsi |
|---|---|---|
| `ecommerce` | `npm run dev` | Menjalankan storefront di mode development |
| `ecommerce` | `npm run build` | Membuat build statis ke folder `dist` |
| `ecommerce` | `npm run preview` | Melihat hasil build secara lokal |
| `admin-dashboard` | `npm run dev` | Menjalankan admin di mode development |
| `admin-dashboard` | `npm run build` | Pemeriksaan tipe dan build admin ke folder `dist` |
| `admin-dashboard` | `npm run preview` | Melihat hasil build admin secara lokal |
| `admin-dashboard` | `npm run lint` | Menjalankan Oxlint |

## Konfigurasi Supabase

1. Buat proyek Supabase.
2. Ambil `Project URL` dan `anon public key` dari menu API Settings.
3. Isi kedua nilai tersebut ke file `.env` storefront dan admin.
4. Jalankan migrasi SQL di Supabase SQL Editor.
5. Daftarkan email admin di tabel `admin_emails`.
6. Login ulang ke admin dashboard setelah migrasi.

Migrasi aktif berada di [supabase/migrations](supabase/migrations). Folder [supabase/functions](supabase/functions) menyimpan fungsi Edge untuk media artikel dan webhook Midtrans Sandbox. Untuk proyek baru, jalankan migrasi pada database kosong sesuai urutan versinya. Untuk proyek yang sudah berjalan, periksa histori migrasi dan uji perubahan di staging sebelum menerapkannya. Arsip SQL lokal tidak diperlukan untuk build aplikasi.

Jangan menonaktifkan RLS. Semua akses data dari browser harus dibatasi oleh policy dan fungsi database.

## Deploy ke Cloudflare Pages

Buat dua project Cloudflare Pages dari repositori GitHub yang sama.

| Aplikasi | Root directory | Build command | Build output |
|---|---|---|---|
| Storefront | `ecommerce` | `npm run build` | `dist` |
| Admin | `admin-dashboard` | `npm run build` | `dist` |

Tambahkan environment variable di masing-masing project Cloudflare Pages:

Storefront:

- `PUBLIC_SUPABASE_URL`
- `PUBLIC_SUPABASE_ANON_KEY`

Admin:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Push ke branch `main` akan memicu build production jika integrasi GitHub aktif. Cloudflare Pages menjalankan build, lalu menyajikan folder `dist` dari CDN.

Tidak ada backend yang perlu di-deploy ke Cloudflare. Backend sudah berjalan di Supabase.

Untuk admin yang memakai React Router, pastikan Cloudflare Pages mengarahkan semua rute SPA ke `index.html`. Tanpa fallback tersebut, refresh di rute seperti `/orders` bisa menghasilkan 404.

Build statis untuk Cloudflare Pages mengambil snapshot produk dan artikel. Untuk membaca katalog dan detail produk saat halaman dibuka, jalankan mode server dari folder `ecommerce`:

```powershell
npm run build:live
$env:HOST = '127.0.0.1'
$env:PORT = '4321'
npm run serve:live
```

Buka `http://127.0.0.1:4321/`. Untuk hasil `build:live`, `serve:live` menjalankan entry point SSR yang dihasilkan adapter Node. `astro preview` di proyek ini ditujukan untuk mengecek hasil build statis.

Di mode server, perubahan katalog terlihat pada kunjungan atau reload halaman berikutnya. Build dilakukan ketika kode atau konfigurasi berubah. Admin tetap mengambil data langsung dari Supabase. Untuk hosting Cloudflare dengan perilaku yang sama, storefront perlu dijalankan di **Cloudflare Workers** dengan adapter Astro. Build dengan `BALLQISH_STOREFRONT_RUNTIME=cloudflare` dan `npm run build`. Adapter menghasilkan konfigurasi di `dist/server/wrangler.json` dari pengaturan proyek. Uji domain preview sebelum mengalihkan domain toko.

### Storefront dinamis di Cloudflare Workers

Hubungkan Worker `ballqish-ecommerce` ke branch `main`, gunakan root `ecommerce`, build command `npm run build:cloudflare`, dan deploy command `npx wrangler deploy --config dist/server/wrangler.json`. Atur `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, dan `PUBLIC_STOREFRONT_ORIGIN` pada **Build variables**. Untuk key frontend gunakan key `anon` dari proyek Supabase yang sama, karena detail produk juga menggunakannya pada header Bearer. Admin tetap dapat memakai Pages.

Untuk checkout demo dengan katalog Ballqish-project, isi `PUBLIC_MIDTRANS_SANDBOX_CLIENT_KEY` pada **Build variables**. Pada **Variables and Secrets** milik Worker, isi:

| Variabel | Nilai |
| --- | --- |
| `BALLQISH_DEMO_CHECKOUT` | `1` |
| `BALLQISH_DEMO_HOSTED_ORIGIN` | Origin HTTPS demo. Pisahkan dengan koma jika domain publik dan `workers.dev` sama-sama dipakai. |
| `BALLQISH_DEMO_ALLOW_SIGNUPS` | `1` agar semua akun pelanggan dengan email terverifikasi bisa checkout di origin demo |
| `BALLQISH_DEMO_BUYERS` | Isi daftar email terverifikasi yang dipisahkan koma untuk akses terbatas saat `BALLQISH_DEMO_ALLOW_SIGNUPS` tidak aktif |
| `SHIPPING_ORIGIN_ID`, `SHIPPING_PACKAGING_WEIGHT_GRAMS` | ID asal RajaOngkir dan berat kemasan dalam gram |
| `BALLQISH_DEMO_SERVICE_ROLE_KEY` | Secret service role dari Ballqish-project |
| `MIDTRANS_SANDBOX_SERVER_KEY`, `MIDTRANS_SANDBOX_SIGNATURE_SECRET_KEY` | Server Key dan Signature Secret Key Midtrans Sandbox |
| `RAJAONGKIR_API_KEY`, `SHIPPING_QUOTE_SECRET` | Secret tarif RajaOngkir dan secret penandatangan kutipan ongkir |

Worker mengarahkan notifikasi transaksi demo ke `/api/local-shipping/midtrans-webhook` pada origin demo. Uji webhook serta rekonsiliasi di origin `workers.dev` sebelum mengalihkan Custom Domain ke Worker. Untuk memakai `ballqish.com`, sesuaikan `BALLQISH_DEMO_HOSTED_ORIGIN`, `PUBLIC_STOREFRONT_ORIGIN`, dan redirect login Supabase. Aktifkan pendaftaran dan konfirmasi email di Supabase Auth untuk mendukung akun baru. Pendaftaran via email untuk pelanggan di luar tim Supabase memerlukan SMTP sendiri. Demo menggunakan QRIS Sandbox dengan pesanan dan stok di database Ballqish-project. Setel `BALLQISH_DEMO_CHECKOUT=0` untuk menjeda demo setelah sesi selesai.

Checkout QRIS berjalan dari localhost dengan Ballqish-staging. Astro membuka toko di `http://localhost:4216`, sementara webhook Sandbox masuk ke Edge Function staging yang dapat dijangkau Midtrans. Katalog biasa dapat tetap berjalan di port 4321. Jalankan ini dari folder `ecommerce` di Windows:

```powershell
npm run checkout:sandbox
```

Tunggu tab simulator Midtrans muncul, lalu klik konfirmasi pembayaran. Runner menyiapkan akun, produk, keranjang, dan tarif sintetis, kemudian menghapus data uji setelah selesai. Jika instalasi alat berbeda, set `BALLQISH_STAGING_CLI` ke path `supabase.exe`, `BALLQISH_PLAYWRIGHT_MODULE` ke modul Playwright, dan `BALLQISH_BROWSER_EXECUTABLE` ke executable Chrome. CLI harus sudah login ke akun yang punya akses Ballqish-staging.

Untuk tes otomatis, jalankan `./scripts/run-midtrans-staging.ps1 -Dev -Storefront -Channel qris -Scenario settlement`. Gunakan `-Scenario cancel` untuk tes pembatalan. `npm run dev` biasa mengikuti Supabase di konfigurasi development. Pembayaran produksi tetap dinonaktifkan.

### Demo dengan katalog Ballqish-project

Dari folder `ecommerce`, jalankan `npm run checkout:demo`, lalu buka `http://localhost:4217/` dan masuk dengan akun Ballqish-project yang sudah terverifikasi. Untuk membatasi demo ke satu akun, gunakan `npm run checkout:demo -- -BuyerEmail nama@example.com`. Apabila login Google diperlukan, tambahkan redirect localhost ini ke daftar redirect Supabase atau gunakan port localhost yang sudah terdaftar dengan opsi `-Port`.

Checkout memakai katalog, alamat, pesanan, dan stok Ballqish-project. Ongkir J&T dibaca dari RajaOngkir dengan asal Sruni, Gedangan, Sidoarjo. Ubah `-ShippingOriginId` atau `-PackagingGrams` jika pengaturan paket berbeda. Pembayaran memakai QRIS Midtrans Sandbox. Gunakan simulator Midtrans dan biarkan checkout terbuka sampai status terverifikasi. Konfirmasi sukses mengikuti alur stok biasa, sehingga jumlah stok berkurang dan pesanan lunas terlihat di admin Ballqish-project. Demo ini berjalan di loopback. Webhook dan rekonsiliasi untuk demo Cloudflare perlu dikonfigurasi dan diuji sebelum dibuka di domain.

## Alur data

Urutan request dari build sampai checkout:

1. Cloudflare Pages menjalankan build storefront.
2. Astro mengambil produk dan artikel dari Supabase saat build.
3. Browser menerima HTML, CSS, dan JavaScript statis.
4. Browser memanggil Supabase untuk login, cart, wishlist, alamat, dan checkout.
5. Checkout memanggil RPC `create_order_secure`. RPC memvalidasi harga produk, memeriksa stok, lalu membuat `orders` dan `order_items`.
6. Admin memanggil Supabase dengan sesi login yang sudah diverifikasi melalui `is_admin()`.

## Keamanan

Aturan berikut berlaku untuk storefront dan admin:

- `anon key` Supabase memang dikirim ke browser. Key ini aman selama RLS aktif dan policy ditulis dengan benar.
- `service_role` key tidak boleh masuk ke frontend, repositori, atau bundle JavaScript.
- Akses admin diverifikasi di database melalui `is_admin()`, bukan hanya dari tampilan.
- Pembuatan pesanan dilakukan melalui RPC server-side agar harga tidak bisa diubah dari browser.
- File `.env` tidak di-commit.
- Folder `sql/` dan catatan internal tidak di-commit.
- Jangan mematikan RLS untuk mempercepat development.

Jika RLS, fungsi `is_admin()`, atau RPC `create_order_secure` belum dibuat, fitur admin dan checkout akan gagal.

### Verifikasi dua langkah dan riwayat admin

Admin memasang verifikasi dua langkah di menu **Keamanan**. Setelah terpasang, `is_admin()` menolak sesi yang belum melewati langkah kedua. Jika ponsel admin hilang, hapus faktornya di Supabase, menu Authentication > Users. Perubahan produk, stok, pesanan, artikel, dan akses admin tercatat di `admin_audit_log`.

### Header keamanan

Header untuk halaman yang dirender Worker diatur di `ecommerce/src/lib/server/security.mjs`. File `public/_headers` hanya berlaku untuk file statis.

## Catatan pengembangan

### Status stok

Skema Ballqish mendukung stok agregat dan stok per ukuran. Gunakan kontrol alokasi stok di admin agar reservasi, konfirmasi pembayaran, dan ketersediaan produk tetap konsisten.

### Stok pesanan yang ditinggalkan

Pesanan yang tidak dibayar melepaskan stoknya sendiri:

| Keadaan | Stok dilepas |
|---|---|
| Belum membuka pembayaran | Saat masa reservasi habis |
| Membuka QRIS, tetapi Midtrans belum mencatat transaksi | 15 menit setelah masa reservasi habis |
| Transaksi tercatat, tetapi tidak dibayar dan kabarnya tidak datang | 60 menit setelah masa reservasi habis |

Katalog langsung menampilkan stok itu sebagai tersedia, dan checkout berikutnya melepas reservasi lama lebih dulu. Jadwal di `supabase/production/enable_order_maintenance_cron.sql` tetap wajib dijalankan selama checkout aktif, agar status pesanan di admin ikut diperbarui. Admin juga dapat membatalkan pesanan yang sudah melewati batas tersebut.

Pembayaran yang datang setelah stok dilepas masuk **Terkendala** untuk diperiksa. Pesanan Sandbox ditandai sebagai simulasi. Pesanan yang lunas tetap mengurangi stok dan masuk laporan setelah selesai, sesuai alur demo.

### Notifikasi admin lewat email

Menu **Notifikasi** menampilkan pesanan baru, pesanan yang menunggu lebih dari 24 jam, pesanan bermasalah, dan stok menipis atau habis. Halaman ini berfungsi segera setelah migrasi `20261228000200_admin_notifications.sql` dijalankan. Pengiriman email memerlukan langkah berikut, cukup sekali:

1. Buat akun gratis di [resend.com](https://resend.com) **memakai alamat email yang akan menerima notifikasi**, lalu buat API key dengan izin mengirim. Tanpa domain terverifikasi, Resend hanya mau mengirim ke alamat pemilik akun itu. Untuk penerima lain, verifikasi `ballqish.com` di Resend dan isi `ADMIN_NOTIFICATION_FROM`.
2. Buat rahasia acak minimal 32 karakter.
3. Pasang fungsi dan rahasianya dari root repositori:

   ```powershell
   supabase secrets set RESEND_API_KEY=isi_api_key ADMIN_NOTIFICATION_SECRET=isi_rahasia --project-ref iajpmjeqgxouqltqrwgp
   supabase functions deploy admin-notifications --no-verify-jwt --project-ref iajpmjeqgxouqltqrwgp
   ```

4. Di SQL Editor, simpan rahasia yang sama: `select vault.create_secret('isi_rahasia','ballqish_admin_notification');`
5. Jalankan `supabase/production/enable_admin_notification_cron.sql`.
6. Buka admin, menu **Notifikasi**, isi alamat email, aktifkan, lalu pilih **Simpan dan kirim email percobaan**.

| Rahasia Edge Function | Isi |
|---|---|
| `RESEND_API_KEY` | API key Resend |
| `ADMIN_NOTIFICATION_SECRET` | Sama dengan `ballqish_admin_notification` di Vault |
| `ADMIN_NOTIFICATION_FROM` | Opsional, misalnya `Ballqish <notifikasi@ballqish.com>` setelah domain terverifikasi |
| `ADMIN_URL` | Opsional, alamat dashboard. Bawaannya `https://ballqish-admin.pages.dev` |

Pengirim memeriksa antrean setiap 10 detik. Setiap pesanan lunas memiliki satu email berisi semua barang dalam pesanan, tujuan kirim setingkat kecamatan dan kota, ongkir, serta total. Pengingat terlambat, kendala, dan stok tampil di dashboard. Pesanan Sandbox diberi tanda `[Simulasi]`. Bila pengiriman gagal, alasannya tampil di menu Notifikasi dan email dicoba lagi sampai enam kali.

### Jumlah pembaca artikel

Migrasi `20261228000300_article_views.sql` mencatat jumlah pembaca per hari tanpa data pengunjung. Satu artikel dihitung sekali per sesi browser. Angkanya tampil di admin, menu **Blog & Artikel**.

### Pembayaran

Checkout demo memakai Midtrans Sandbox untuk simulasi QRIS dan RajaOngkir untuk tarif J&T. Pembayaran live belum diaktifkan. Lihat bagian demo lokal untuk konfigurasi dan cara uji.

### Modul pengrajin

Modul pengrajin dan bahan tidak menjadi bagian dari skema Ballqish yang baru.

### Pengujian

Jalankan build kedua aplikasi dan lint admin. Uji toko menggunakan `node --test scripts/input-validation.test.mjs scripts/midtrans-webhook.test.mjs scripts/shipping.test.mjs scripts/store.test.mjs scripts/admin-notification-email.test.mjs` dari folder `ecommerce`. Untuk uji database lokal, jalankan `node supabase/tests/run-local.mjs` dari root setelah mengisi `BALLQISH_PGLITE_MODULE` dengan lokasi modul PGlite lokal. Verifikasi integrasi pembayaran pada Sandbox.

## Kontribusi

Ikuti aturan berikut sebelum mengirim perubahan:

- Buat branch baru untuk setiap perubahan.
- Jalankan `npm run build` di aplikasi yang berubah.
- Jalankan `npm run lint` di `admin-dashboard` jika mengubah kode admin.
- Jangan commit `.env`, `sql/`, atau catatan internal.
- Pertahankan ID, class, dan atribut `data-*` yang dipakai JavaScript saat mengubah tampilan.
- Uji perubahan tampilan di lebar ponsel dan desktop.
- Untuk perubahan database, buat file migrasi baru dan minta maintainer menjalankannya di Supabase.
