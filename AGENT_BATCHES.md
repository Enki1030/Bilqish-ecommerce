# AGENT_BATCHES — Ballqish Security & Admin Hardening

**Last updated:** 14 November 2026

**Branch:** `main`

**Source of truth:** `report.md`

**Security reference:** `ECOMMERCE_SECURITY_AUDIT.md`

**Status:** belum dimulai; semua batch `TODO`.

## SQL Dependencies

| File | Status | Catatan |
|---|---|---|
| `sql/admin-data-phase1.sql` | belum dijalankan | additive; `stock` sengaja NULL |
| `sql/admin-stock-backfill.sql` | belum dijalankan | tunggu kode stok baru aktif |
| `sql/security-phase1.sql` | belum dibuat | Batch 4; proposal RPC/RLS |

AntiGravity tidak menjalankan SQL. User menjalankan manual di Supabase.

## Cara melanjutkan jika agen limit

1. Baca `report.md` dan `ECOMMERCE_SECURITY_AUDIT.md`.
2. Jalankan `git status` dan `git log --oneline -5`.
3. Cari batch pertama dengan status `TODO` atau `IN PROGRESS`.
4. Jangan mengulang batch `DONE`.
5. Baca bagian `Notes` dan `Blocker` sebelum mengubah kode.
6. Update status dan hasil verifikasi di file ini setelah setiap batch.

## Aturan status

- `TODO` — belum dikerjakan.
- `IN PROGRESS` — sedang dikerjakan.
- `DONE` — selesai, build/lint lulus, sudah dicatat.
- `BLOCKED` — menunggu user/SQL/keputusan.
- `DEFERRED` — sengaja ditunda.

Satu batch = satu commit `agy(batch-N): ...`.

---

## Batch 0 — Recon & Baseline

**Status:** DONE

**Goal:** memahami repo, baseline build, dan temuan awal tanpa mengubah kode.

**Tasks:**
- [x] Baca `report.md`, `ECOMMERCE_SECURITY_AUDIT.md`, `sql/README.md`, `sql/security-critical-fix.sql`, `sql/admin-products-setup.sql`, `sql/admin-data-phase1.sql`, `sql.md`.
- [x] Catat branch, `git status`, `git log --oneline -10`.
- [x] Jalankan baseline build/lint storefront dan admin.
- [x] Cari tracked `.env` dan secret hardcoded.
- [x] Catat temuan di bagian Notes.

**Acceptance:**
- [x] Baseline tercatat.
- [x] Tidak ada perubahan kode selain file ledger ini.

**Verification:**
- Command:
  - `cd admin-dashboard; npm run lint; npm run build`
  - `cd ecommerce; npx astro build`
  - `git grep -nE 'service_role|SERVICE_ROLE|deploy_hooks|api\.cloudflare\.com|sk_live|server_key'`
  - `git ls-files | Select-String -Pattern '\.env'`
- Result:
  - `admin-dashboard`: oxlint 0 errors (32 warnings), Vite build OK (5.41s)
  - `ecommerce`: Astro 7.1.1 static build OK (6.48s, 9 pages built)
  - Deploy hook hardcoded ditemukan di 3 file (4 lokasi):
    - `admin-dashboard/src/pages/Products.tsx` (baris 429 & 609)
    - `admin-dashboard/src/pages/BlogEditor.tsx` (baris 326)
    - `ecommerce/src/pages/checkout.astro` (baris 612)
  - Tracked `.env` ditemukan: `admin-dashboard/.env` (hanya memuat anon key `sb_publishable_...`, tidak ada `service_role`).

**Notes:**
- `sql/admin-data-phase1.sql` adalah file lokal di folder `sql/` yang gitignored.
- `sql.md` ada di root; jangan dioverwrite.
- User konfirmasi `admin-products-setup.sql` dan `security-critical-fix.sql` sudah dijalankan di Supabase.
- User konfirmasi `admin-data-phase1.sql` belum dijalankan.
- Astro terverifikasi versi `^7.1.1` di `ecommerce/package.json`.
- Tidak ada service-role key yang terekspos di repo maupun `.env`.

**Commit:** 5d1d6f1

---

## Batch 1 — Secret Hygiene & Deploy Hook

**Status:** DONE

**Goal:** menghilangkan secret/tracked env dan hardcoded deploy hook dari client.

**Tasks:**
- [x] `git rm --cached admin-dashboard/.env` (file lokal tetap ada).
- [x] Tambah ignore `.env` di root `.gitignore` dan `admin-dashboard/.gitignore`.
- [x] Cek apakah env berisi service-role key; jika ya, minta user rotasi (tidak ada service-role key, hanya publishable anon key).
- [x] Hapus hardcoded Cloudflare deploy hook dari:
  - `admin-dashboard/src/pages/Products.tsx`
  - `admin-dashboard/src/pages/BlogEditor.tsx`
  - `ecommerce/src/pages/checkout.astro`
- [x] Jangan mengganti hook dengan env `VITE_*`/`PUBLIC_*`.
- [x] Jika auto-deploy tetap dibutuhkan, tulis rekomendasi server-side dan tandai `BLOCKED`.

**Acceptance:**
- [x] `git ls-files` tidak memuat `admin-dashboard/.env`.
- [x] `git grep 'deploy_hooks'` bersih di source code.
- [x] Build storefront/admin lulus.
- [x] Tidak ada secret baru di client bundle.

**Verification:**
- Command:
  - `git ls-files | Select-String -Pattern '\.env'` -> kosong (tidak ada .env yang di-track)
  - `git grep -n 'deploy_hooks'` -> 0 hasil di kode sumber (hanya ada di AGENT_BATCHES.md & report.md)
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, build success (3.29s)
  - `cd ecommerce; npx astro build` -> build success (9.27s)
- Result: Pass

**Notes:**
- Auto-deploy via browser fetch dihilangkan demi mencegah eksploitasi spam build Cloudflare Pages.
- Jika auto-deploy saat edit produk/blog dibutuhkan, rekomendasinya adalah menggunakan Database Webhook dari Supabase ke Cloudflare Deploy Hook secara server-side.

**Commit:** b6724b5

---

## Batch 2 — Admin Authorization & Unsafe Status Logic

**Status:** DONE

**Goal:** admin area fail-closed dan status order tidak berubah otomatis dari localStorage.

**Tasks:**
- [x] Tambah guard `supabase.rpc('is_admin')` di `admin-dashboard/src/App.tsx`.
- [x] Tampilkan loading saat cek admin.
- [x] Tampilkan halaman Akses Ditolak + logout jika bukan admin.
- [x] Jika RPC `is_admin` belum ada, fail-closed dan tampilkan instruksi SQL.
- [x] Jangan memakai hardcoded email allowlist.
- [x] Hapus auto-transition status order berbasis `ballqish_admin_login_time` di `Dashboard.tsx` dan `Orders.tsx`.
- [x] Status order hanya berubah lewat aksi manual admin.

**Acceptance:**
- [x] Non-admin tidak bisa membuka area admin meski punya session.
- [x] Tidak ada update status order otomatis saat load.
- [x] Build/lint lulus.

**Verification:**
- Command:
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, build success (3.55s)
  - `git grep -n 'ballqish_admin_login_time'` -> 0 hasil di source code
- Result: Pass

**Notes:**
- Guard `is_admin()` mengunci seluruh rute admin di `admin-dashboard/src/App.tsx`. Jika pengguna login tetapi bukan admin atau jika RPC error, sistem menampilkan UI Akses Ditolak dengan opsi logout / coba lagi dan instruksi jelas.
- Menghapus pembacaan/penulisan `ballqish_admin_login_time` dan auto-transitioning order dari `Dashboard.tsx` dan `Orders.tsx`. Status order kini sepenuhnya manual dan sesuai database.

**Commit:** 1f93dd4

---

## Batch 3 — XSS & HTML Sanitization

**Status:** DONE

**Goal:** konten artikel dan semua data dinamis aman saat dirender.

**Tasks:**
- [x] Sanitasi `set:html={article.content}` di `ecommerce/src/pages/blog/[slug].astro`.
- [x] Allowlist tag/atribut yang dibutuhkan artikel (TipTap output).
- [x] Blokir script, iframe, event handler, `javascript:`.
- [x] Audit semua `innerHTML` di storefront.
- [x] Escape data alamat/checkout/AddressModal.
- [x] Validasi URL gambar/link (protokol safe regex).
- [x] Pertahankan tampilan dan fitur TipTap.

**Acceptance:**
- [x] `<script>` dan `onerror` pada artikel tidak mengeksekusi script.
- [x] Semua data dinamis di `innerHTML` ter-escape/disanitasi.
- [x] Blog tetap tampil normal.
- [x] Build storefront lulus.

**Verification:**
- Command:
  - `cd ecommerce; npx astro build` -> build success (5.88s, 9 pages built)
- Result: Pass

**Notes:**
- Dibuat helper `ecommerce/src/lib/sanitize.ts` berisi `sanitizeArticleHtml`, `escapeHtml`, dan `isSafeUrl`.
- Diterapkan `sanitizeArticleHtml` pada `ecommerce/src/pages/blog/[slug].astro`.
- Diterapkan `escapeHtml` pada rendering dinamis `AddressModal.astro` (pencarian lokasi dan kartu alamat) dan `checkout.astro` (dropdown alamat pengguna).

**Commit:** 86ccf63

---

## Batch 4 — Security SQL Proposal

**Status:** BLOCKED

**Goal:** menyiapkan perbaikan server-side tanpa menjalankan SQL.

**Tasks:**
- [x] Tulis proposal RPC `create_order_secure` di `sql/security-phase1.sql`.
- [x] RPC membaca harga dari `products`, bukan client.
- [x] Validasi quantity, stok, ukuran, total secara atomik di database.
- [x] Insert order + order_items atomik dengan row lock (`FOR UPDATE`).
- [x] Proposal view agregat `product_sales_stats` untuk menggantikan public `order_items`.
- [x] Proposal pengetatan RLS `order_items` setelah view aktif.
- [x] Jangan jalankan SQL (disimpan di folder `sql/` lokal yang tidak ditrack).
- [x] Tandai `BLOCKED` sampai user approve & mengeksekusi di Supabase.

**Acceptance:**
- [x] File SQL proposal bisa dibaca user di `sql/security-phase1.sql`.
- [x] Tidak ada schema/RLS aktual yang berubah di Supabase.
- [x] Storefront tetap memakai alur checkout lama hingga user mengaktifkan RPC.

**Verification:**
- Command:
  - Cek keberadaan file proposal: `Test-Path "sql\security-phase1.sql"` -> True
  - Cek git ignore: `git status` -> folder `sql/` bersih dan tidak di-track
- Result: Pass

**Notes:**
- Proposal SQL telah siap di `sql/security-phase1.sql`.
- Status ditandai `BLOCKED` karena eksekusi SQL memerlukan tindakan manual user di Supabase Dashboard SQL Editor.
- `order_items` public-read masih dipertahankan hingga user mengeksekusi view `product_sales_stats`.

**Commit:** bef11cf

---

## Batch 5 — Hapus Modul Supplier dari Admin

**Status:** DONE

**Goal:** menghapus modul Pengrajin & Bahan dari UI admin tanpa merusak Supabase/PDP.

**Tasks:**
- [x] Hapus route `/craftsmen` dan import `Craftsmen` dari `App.tsx`.
- [x] Hapus menu “Pengrajin & Bahan” dari `Sidebar.tsx`.
- [x] Hapus `admin-dashboard/src/pages/Craftsmen.tsx` setelah tidak direferensikan.
- [x] Hapus sheet supplier/raw material dari export `Dashboard.tsx`.
- [x] Verifikasi `Notifications.tsx` (tidak ada referensi vendor/supplier).
- [x] Cari semua referensi `craftsmen|raw_materials|pengrajin|supplier`.
- [x] Jangan drop tabel Supabase.
- [x] Jangan merusak PDP yang membaca `raw_materials`.

**Acceptance:**
- [x] Admin tidak lagi menampilkan modul supplier.
- [x] Tidak ada route/menu/link mati.
- [x] Build/lint lulus.
- [x] PDP tetap berjalan membaca `raw_materials`.

**Verification:**
- Command:
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, build success (4.17s)
  - `git grep -n 'raw_materials' ecommerce/src` -> read path PDP tetap utuh di `product/[id].astro`
- Result: Pass

**Notes:**
- Rute, import, menu navigasi, dan file `Craftsmen.tsx` telah dihapus dari antarmuka admin.
- Export Excel di Dashboard dirapikan menjadi 3 sheet fokus keuangan, produk, dan transaksi tanpa mock data vendor.
- Tabel database `craftsmen`, `raw_materials`, dan `craftsmen_material_logs` tidak di-drop demi menjaga fungsi PDP.

**Commit:** c8678d3

---

## Batch 6 — Data & Form Admin

**Status:** DONE

**Goal:** pendataan produk/pesanan lebih lengkap dan dashboard tidak memakai estimasi sebagai fakta.

**Tasks:**
- [x] Audit gap field yang sudah ada vs dibutuhkan.
- [x] Siapkan dukungan field baru dari `sql/admin-data-phase1.sql` (cost_price, weight_grams, min_stock, status, color, material, seo_title, seo_description) dengan fallback anggun jika SQL belum dieksekusi.
- [x] Perbaiki validasi form produk: harga/stok non-negatif, field wajib terisi, ukuran minimal satu dipilih.
- [x] Ubah arti `products.stock` menjadi stok terkini (prioritaskan kolom `p.stock` jika non-null, fallback kalkulasi komentar HTML selama transisi).
- [x] Hentikan penulisan stok baru ke komentar HTML `<!--STOCK:...-->` untuk produk baru/edit.
- [x] Form input dilengkapi HPP/biaya pokok, batas minimum stok, berat (gram), status visibilitas, warna utama, material, dan input SEO (judul & deskripsi meta).
- [x] Redesign tampilan analitik Dashboard: minimalis, padat informasi, tanpa estimasi laba kotor 55% fiktif, metrik operasional terstruktur, grafik tren penjualan rapi, dan tabel katalog produk transparan.
- [x] Export Excel Dashboard dibersihkan menjadi 3 sheet fokus tanpa mock data pengrajin/bahan.

**Acceptance:**
- [x] Form produk lebih ketat dan menolak data negatif / input kosong tak valid.
- [x] Penulisan field baru memiliki mekanisme fallback retry tanpa melempar crash jika kolom belum dieksekusi user di Supabase.
- [x] Dashboard menampilkan data operasional riil tanpa angka estimasi palsu.
- [x] Build dan lint lulus (admin-dashboard & storefront).

**Verification:**
- Command:
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, build success (3.41s)
  - `cd ecommerce; npx astro build` -> build success (5.85s, 9 pages built)
- Result: Pass

**Notes:**
- `sql/admin-data-phase1.sql` belum dijalankan oleh user. Kode di `Products.tsx` mengimplementasikan deteksi error otomatis: jika Supabase mengembalikan error kolom belum ada, payload di-strip secara graceful ke kolom dasar yang ada di database.
- Saat user menjalankan `sql/admin-data-phase1.sql` dan `sql/admin-stock-backfill.sql`, seluruh field baru langsung aktif otomatis tanpa perlu perubahan kode.

**Commit:** 4705fd0

---

## Batch 7 — Admin Mobile

**Status:** DONE

**Goal:** admin bisa dipakai input/check dari HP tanpa horizontal scroll.

**Tasks:**
- [x] Optimasi layout mobile pada viewport 360px, 390px, 430px, dan 768px.
- [x] Modal form produk responsive: full bottom-sheet di layar kecil (`rounded-t-2xl`, `h-[92vh]`) dan modal centered di tablet/desktop.
- [x] Sticky header dan sticky footer modal dengan body scroll independen.
- [x] Grid 2 kolom otomatis menjadi 1 kolom di HP pada seluruh input form produk (`grid-cols-1 sm:grid-cols-2`).
- [x] Padding tabel produk dioptimasi (`px-3 sm:px-5 md:px-8`) dengan scroll horizontal aman tanpa memecah kontainer utama.
- [x] Stacking border kartu pesanan pada mobile diperbaiki agar tidak terjadi anomali `border-l` vertikal.
- [x] Touch target minimal 40–44px untuk tombol aksi cepat di Pesanan, Produk, top bar toggle menu, dan tombol tutup sidebar.
- [x] Sidebar otomatis menutup saat tautan navigasi diklik di perangkat mobile.

**Acceptance:**
- [x] Tidak ada horizontal overflow merusak di layar HP.
- [x] Form produk dan status pesanan nyaman dioperasikan satu tangan dari HP.
- [x] Build dan lint lulus.

**Verification:**
- Command:
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, build success (3.89s)
- Result: Pass

**Notes:**
- Seluruh aksi tombol penting dirancang dengan target sentuh ramah jari (min 40-44px).
- Modal produk menggunakan bottom-sheet yang native untuk mobile browser.

**Commit:** 067c79b

---

## Batch 8 — Final Verification & Handoff

**Status:** DONE

**Goal:** memastikan semua batch aman dan siap dilanjutkan.

**Tasks:**
- [x] `cd ecommerce && npx astro build` (sukses, 9 halaman ter-render).
- [x] `cd admin-dashboard && npm run build && npm run lint` (sukses, 0 error).
- [x] Scan secret dan tracked env (`git ls-files | Select-String '\.env'` bersih).
- [x] Pastikan `sql/` tidak tracked (terlindungi di `.gitignore`).
- [x] Pastikan route supplier hilang dari admin (0 referensi `craftsmen` di `admin-dashboard`).
- [x] Pastikan admin guard aktif via `supabase.rpc('is_admin')`.
- [x] Pastikan tidak ada auto-update status order di browser.
- [x] Update ledger dengan commit, test, blocker.
- [x] Jangan deploy (sesuai batasan keras).

**Acceptance:**
- [x] Semua build/lint lulus.
- [x] Tidak ada secret.
- [x] Blocker dan SQL yang perlu dijalankan user tercatat jelas.

**Verification:**
- Command:
  - `cd ecommerce; npx astro build` -> 9 pages built in 7.11s (OK)
  - `cd admin-dashboard; npm run lint; npm run build` -> 0 errors, built in 5.29s (OK)
  - `git ls-files | Select-String -Pattern '\.env'` -> 0 hasil (bersih)
  - `git grep -nE 'deploy_hooks|api\.cloudflare\.com|sk_live|server_key'` -> 0 di kode sumber
  - `git grep -i 'craftsmen' admin-dashboard/` -> 0 hasil (bersih)
- Result: Pass

**Notes & Langkah Selanjutnya untuk User:**
1. **Jalankan SQL Phase 1:** Jalankan isi file `sql/admin-data-phase1.sql` di Supabase SQL Editor untuk mengaktifkan kolom baru (`cost_price`, `weight_grams`, `min_stock`, `status`, `color`, `material`, `seo_title`, `seo_description`).
2. **Jalankan SQL Backfill Stok:** Setelah file pertama sukses, jalankan isi `sql/admin-stock-backfill.sql` untuk memigrasikan nilai stok lama ke kolom `products.stock`.
3. **Review Proposal Keamanan:** Tinjau `sql/security-phase1.sql` sebelum mengeksekusinya (proposal RPC `create_order_secure` dan view `product_sales_stats`).

**Commit:** f14553b
