import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useOwnerFeedback } from '../components/OwnerFeedback';

type LogEntry = { id: number; created_at: string; actor_email: string | null; action: 'insert' | 'update' | 'delete';
  entity: string; label: string | null; changes: Record<string, 'diubah' | { dari: unknown; menjadi: unknown }> };

const pageSize = 50;
const actions = { insert: 'Menambah', update: 'Mengubah', delete: 'Menghapus' };
const entities: Record<string, string> = { products: 'produk', product_size_stocks: 'stok ukuran', sole_options: 'pilihan sol',
  articles: 'artikel', orders: 'pesanan', admin_emails: 'akses admin',
  admin_notification_settings: 'pengaturan notifikasi' };
const fields: Record<string, string> = { price: 'Harga', cost_price: 'HPP', stock: 'Stok', status: 'Status', name: 'Nama', title: 'Judul',
  description: 'Deskripsi', content: 'Isi artikel', image_url: 'Foto utama', gallery_urls: 'Galeri', min_stock: 'Batas stok menipis',
  fulfillment_status: 'Tahap pesanan', payment_status: 'Pembayaran', tracking_number: 'Resi',
  recipients: 'Penerima email', enabled: 'Email aktif', kinds: 'Jenis email' };
const show = (value: unknown) => value === null || value === undefined || value === '' ? 'kosong'
  : (typeof value === 'object' ? JSON.stringify(value) : String(value)).slice(0, 80);

function TwoStep() {
  const feedback = useOwnerFeedback();
  const [factor, setFactor] = useState<string | null>();
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.mfa.listFactors();
    setFactor(error ? undefined : data.totp[0]?.id ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function start() {
    setBusy(true);
    // Pemasangan yang ditinggalkan sebelumnya menghalangi pemasangan baru.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const item of existing?.all ?? []) if (item.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: item.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Ballqish Admin' });
    setBusy(false);
    if (error) void feedback.alert('Verifikasi dua langkah belum bisa dipasang. Pastikan TOTP aktif di pengaturan Supabase Auth.', 'Gagal memasang');
    else setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!setup) return;
    setBusy(true);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code });
    setBusy(false);
    setCode('');
    if (error) { void feedback.alert('Kode belum cocok. Masukkan kode terbaru dari aplikasi.', 'Kode salah'); return; }
    setSetup(null);
    await load();
  }

  async function remove() {
    if (!factor || !await feedback.confirm('Akun ini kembali hanya memakai kata sandi.', 'Matikan verifikasi dua langkah?', 'Matikan')) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor });
    if (error) void feedback.alert('Verifikasi dua langkah belum bisa dimatikan. Coba lagi.');
    await load();
  }

  return (
    <section className="ledger-panel space-y-4" aria-labelledby="two-step-title">
      <div>
        <h2 id="two-step-title" className="ledger-heading">Verifikasi dua langkah</h2>
        <p className="owner-subtitle">{factor ? 'Aktif. Setiap masuk perlu kode dari aplikasi autentikator.'
          : factor === null ? 'Belum aktif. Pasang agar kata sandi yang bocor tidak cukup untuk membuka dashboard.' : 'Memuat status...'}</p>
      </div>
      {factor && <button type="button" className="owner-control" onClick={() => void remove()}>Matikan</button>}
      {factor === null && !setup && <button type="button" className="owner-control owner-control-primary" disabled={busy} onClick={() => void start()}>Pasang sekarang</button>}
      {setup && <form onSubmit={confirm} className="space-y-4">
        <p className="text-sm">Pindai kode ini dengan Google Authenticator atau aplikasi sejenis, lalu masukkan 6 angka yang muncul.</p>
        <img src={setup.qr} alt="Kode QR untuk aplikasi autentikator" width={180} height={180} className="bg-white" />
        <p className="text-sm">Tidak bisa memindai? Ketik kode ini: <code className="break-all">{setup.secret}</code></p>
        <label className="grid gap-1 text-sm font-semibold">Kode 6 angka
          <input required value={code} onChange={event => setCode(event.target.value.replace(/\D/g, ''))} inputMode="numeric"
            autoComplete="one-time-code" pattern="\d{6}" maxLength={6} className="owner-control w-40" />
        </label>
        <button type="submit" className="owner-control owner-control-primary" disabled={busy || code.length !== 6}>Aktifkan</button>
      </form>}
      {feedback.dialog}
    </section>
  );
}

function ChangeLog() {
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'pending-migration' | 'failed'>('loading');
  const [more, setMore] = useState(false);

  const load = useCallback(async (before?: number) => {
    setState('loading');
    let query = supabase.from('admin_audit_log').select('id,created_at,actor_email,action,entity,label,changes')
      .order('id', { ascending: false }).limit(pageSize);
    if (before) query = query.lt('id', before);
    const { data, error } = await query;
    if (error) {
      setState(error.code === 'PGRST205' ? 'pending-migration' : 'failed');
      return;
    }
    setEntries(current => before ? [...current, ...data as LogEntry[]] : data as LogEntry[]);
    setMore(data.length === pageSize);
    setState('ready');
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="ledger-panel" aria-labelledby="change-log-title">
      <h2 id="change-log-title" className="ledger-heading">Riwayat perubahan</h2>
      <p className="owner-subtitle">Siapa mengubah produk, stok, pesanan, artikel, dan akses admin.</p>
      {state === 'pending-migration' && <p role="status" className="mt-4 text-sm text-[#71717A]">Pencatatan riwayat menunggu aktivasi migrasi Keamanan di Supabase.</p>}
      {state === 'failed' && <p role="alert" className="mt-4 text-sm text-rose-700">Riwayat belum bisa dimuat. Periksa koneksi dan akses akun admin.</p>}
      {state === 'ready' && !entries.length && <p className="mt-4 text-sm">Belum ada perubahan yang tercatat.</p>}
      <ol className="mt-4 divide-y divide-gray-200">
        {entries.map(entry => <li key={entry.id} className="py-3 text-sm">
          <p><strong>{entry.actor_email ?? 'Sistem'}</strong> {actions[entry.action].toLowerCase()} {entities[entry.entity] ?? entry.entity}{entry.label ? ` “${entry.label}”` : ''}</p>
          {Object.entries(entry.changes).map(([key, value]) => <p key={key} className="mt-1 break-words text-gray-600">
            {fields[key] ?? key}: {value === 'diubah' ? 'diperbarui' : `${show(value.dari)} → ${show(value.menjadi)}`}</p>)}
          <time dateTime={entry.created_at} className="mt-1 block text-gray-500">{new Date(entry.created_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time>
        </li>)}
      </ol>
      {state === 'loading' && <p className="mt-4 text-sm">Memuat riwayat...</p>}
      {more && state === 'ready' && <button type="button" className="owner-control mt-3" onClick={() => void load(entries.at(-1)?.id)}>Muat lebih banyak</button>}
    </section>
  );
}

export default function Security() {
  return <div className="owner-page space-y-5 pb-12">
    <header><h1>Keamanan</h1><p className="owner-subtitle">Lindungi akun admin dan pantau perubahan data toko.</p></header>
    <TwoStep />
    <ChangeLog />
  </div>;
}
