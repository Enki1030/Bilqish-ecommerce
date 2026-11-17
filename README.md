# Ballqish

Ballqish adalah produsen sepatu pantofel handmade dari Desa Sruni, Kecamatan Gedangan, Sidoarjo. Repositori ini berisi dua aplikasi web untuk penjualan eceran dan grosir:

- `ecommerce`: storefront untuk pelanggan.
- `admin-dashboard`: dashboard untuk admin toko.

Keduanya memakai Supabase sebagai backend. Tidak ada server Node atau API sendiri yang berjalan di produksi.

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

Checkout belum terhubung ke payment gateway. Pesanan dibuat melalui Remote Procedure Call (RPC) `create_order_secure`, lalu admin memproses status pesanan secara manual.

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
- Notifikasi stok menipis dan pesanan baru.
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

Storefront memakai `output: 'static'`. Halaman beranda, detail produk, dan artikel dibuat saat build dengan data dari Supabase. Setelah menambah produk atau artikel, jalankan build ulang agar halaman baru tersedia. Data transaksi tetap live karena dipanggil browser langsung ke Supabase.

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

File migrasi yang dipakai:

| File | Fungsi |
|---|---|
| `admin-products-setup.sql` | Tabel admin, kolom produk, opsi sol, dan policy dasar |
| `security-critical-fix.sql` | Perbaikan RLS untuk pesanan, alamat, artikel, dan data pengrajin |
| `admin-data-phase1.sql` | Field HPP, stok, berat, status, SEO, pembayaran, dan pengiriman |
| `security-phase1.sql` | RPC `create_order_secure` dan view agregat penjualan |
| `admin-stock-backfill.sql` | Backfill stok setelah kode stok baru aktif |
| `fix-delete-product-fk.sql` | Perbaikan foreign key agar riwayat pesanan tetap ada saat produk dihapus |

Jalankan migrasi secara berurutan dan backup database sebelum mengubah schema. `admin-stock-backfill.sql` hanya boleh dijalankan setelah kode admin dan halaman produk memakai `products.stock` sebagai stok terkini.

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

Halaman produk dan artikel storefront dibuat saat build. Setelah menambah produk atau artikel baru, jalankan deployment ulang. Jika memakai custom domain dan perubahan belum terlihat, tunggu proses deploy selesai lalu bersihkan cache Cloudflare.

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

## Catatan pengembangan

### Status stok

Stok produk masih dalam masa transisi. Kolom `products.stock` menjadi stok terkini setelah migrasi dan backfill selesai. Sebelum backfill, beberapa halaman masih menghitung stok dari total `order_items`. Jangan mengisi `stock` langsung dari stok awal tanpa menjalankan backfill karena stok bisa terpotong dua kali.

### Pembayaran

Checkout mencatat pesanan dan metode pembayaran yang dipilih. Pembayaran online belum terintegrasi dengan Midtrans atau gateway lain. Status pembayaran masih dikelola manual.

### Modul pengrajin

Modul pengrajin dan bahan sudah dihapus dari tampilan admin. Tabel `craftsmen` dan `raw_materials` tetap dipertahankan karena halaman produk masih membaca data `raw_materials`.

### Pengujian

Belum ada test suite otomatis. Verifikasi perubahan dilakukan dengan build kedua aplikasi dan pengecekan manual pada alur utama: login, katalog, detail produk, cart, wishlist, checkout, riwayat pesanan, dan admin.

## Kontribusi

Ikuti aturan berikut sebelum mengirim perubahan:

- Buat branch baru untuk setiap perubahan.
- Jalankan `npm run build` di aplikasi yang berubah.
- Jalankan `npm run lint` di `admin-dashboard` jika mengubah kode admin.
- Jangan commit `.env`, `sql/`, atau catatan internal.
- Pertahankan ID, class, dan atribut `data-*` yang dipakai JavaScript saat mengubah tampilan.
- Uji perubahan tampilan di lebar ponsel dan desktop.
- Untuk perubahan database, buat file migrasi baru dan minta maintainer menjalankannya di Supabase.
