import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Box, Clock, RefreshCw, ShoppingBag } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useOwnerFeedback } from '../components/OwnerFeedback';
import { notificationKinds, notificationsChanged } from '../lib/notifications';
import type { AdminNotification, NotificationKind, NotificationSettings } from '../lib/notifications';

const pageSize = 50;
const icons = { new_order: ShoppingBag, late_order: Clock, order_issue: AlertTriangle, low_stock: Box };
const actions = { new_order: 'Proses pesanan', late_order: 'Tindak lanjuti', order_issue: 'Periksa pesanan', low_stock: 'Perbarui stok' };
const filters: { id: string; label: string; kinds: NotificationKind[] }[] = [
  { id: 'all', label: 'Semua', kinds: notificationKinds.map(kind => kind.id) },
  { id: 'orders', label: 'Pesanan', kinds: ['new_order', 'late_order', 'order_issue'] },
  { id: 'stock', label: 'Stok', kinds: ['low_stock'] },
];
const emailLabels = { pending: null, sending: null, sent: 'Email terkirim', failed: 'Email gagal', skipped: null };
const time = (value: string) => new Date(value).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const setupHelp = 'Pastikan migrasi database terbaru sudah dijalankan, lalu coba lagi.';

function NotificationList() {
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [history, setHistory] = useState(false);
  const [filter, setFilter] = useState('all');
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [more, setMore] = useState(false);

  const load = useCallback(async (before?: number) => {
    setState('loading');
    const refreshed = before ? { error: null } : await supabase.rpc('refresh_admin_notifications');
    let query = supabase.from('admin_notifications')
      .select('id,kind,title,body,link,created_at,read_at,resolved_at,email_status').neq('kind', 'test');
    query = history ? query.not('resolved_at', 'is', null) : query.is('resolved_at', null);
    if (before) query = query.lt('id', before);
    const { data, error } = refreshed.error ? { data: null, error: refreshed.error }
      : await query.order('id', { ascending: false }).limit(pageSize);
    if (error || !data) { setState('failed'); return; }
    setItems(current => before ? [...current, ...data as AdminNotification[]] : data as AdminNotification[]);
    setMore(data.length === pageSize);
    setState('ready');
    window.dispatchEvent(new Event(notificationsChanged));
  }, [history]);
  useEffect(() => { void load(); }, [load]);

  async function markRead(ids: number[] | null) {
    const { error } = await supabase.rpc('mark_admin_notifications_read', { targets: ids });
    if (error) return;
    const now = new Date().toISOString();
    setItems(current => current.map(item => !item.read_at && (!ids || ids.includes(item.id)) ? { ...item, read_at: now } : item));
    window.dispatchEvent(new Event(notificationsChanged));
  }

  const kinds = filters.find(option => option.id === filter)!.kinds;
  const visible = items.filter(item => kinds.includes(item.kind));

  return <section className="ledger-panel" aria-labelledby="notification-list-title">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="notification-list-title" className="ledger-heading">{history ? 'Sudah selesai' : 'Perlu perhatian'}</h2>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="owner-control" aria-pressed={history} onClick={() => setHistory(value => !value)}>{history ? 'Lihat yang aktif' : 'Lihat riwayat'}</button>
        {!history && items.some(item => !item.read_at) && <button type="button" className="owner-control" onClick={() => void markRead(null)}>Tandai semua dibaca</button>}
        <button type="button" className="owner-control" disabled={state === 'loading'} onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" />Muat ulang</button>
      </div>
    </div>
    <div className="owner-list-tabs mt-4" role="group" aria-label="Jenis notifikasi">
      {filters.map(option => <button key={option.id} type="button" aria-pressed={filter === option.id} onClick={() => setFilter(option.id)}>
        {option.label}<span>{items.filter(item => option.kinds.includes(item.kind)).length}</span></button>)}
    </div>
    {state === 'failed' && <p role="alert" className="mt-5 text-sm text-rose-700">Notifikasi gagal dimuat. {setupHelp}</p>}
    {state === 'loading' && !items.length && <p className="mt-5 text-sm">Memuat notifikasi...</p>}
    {state === 'ready' && !visible.length && <p className="mt-5 text-sm">{history ? 'Belum ada notifikasi yang selesai.' : 'Tidak ada yang perlu ditindaklanjuti.'}</p>}
    {state !== 'failed' && <ul className="mt-3 divide-y divide-gray-200">
      {visible.map(item => {
        const Icon = icons[item.kind];
        const unread = !item.read_at && !item.resolved_at;
        return <li key={item.id} className="flex flex-wrap items-start gap-3 py-4 sm:flex-nowrap">
          <Icon size={20} aria-hidden="true" className={'mt-0.5 shrink-0 ' + (item.kind === 'order_issue' || item.kind === 'late_order' ? 'text-rose-700' : 'text-gray-600')} />
          <div className="min-w-0 flex-1 basis-60">
            <h3 className={'text-[15px] ' + (unread ? 'font-bold' : 'font-medium')}>{item.title}{unread && <span className="sr-only"> (belum dibaca)</span>}</h3>
            <p className="mt-1 text-sm text-gray-700">{item.body}</p>
            <p className="mt-1 text-[13px] text-gray-600"><time dateTime={item.created_at}>{time(item.created_at)}</time>
              {item.resolved_at && ` · Selesai ${time(item.resolved_at)}`}{emailLabels[item.email_status] && ` · ${emailLabels[item.email_status]}`}</p>
          </div>
          {!item.resolved_at && <Link to={item.link} className="owner-control shrink-0" onClick={() => { if (unread) void markRead([item.id]); }}>{actions[item.kind]}</Link>}
        </li>;
      })}
    </ul>}
    {more && state === 'ready' && <button type="button" className="owner-control mt-3" onClick={() => void load(items.at(-1)?.id)}>Muat lebih banyak</button>}
  </section>;
}

function EmailSettings() {
  const feedback = useOwnerFeedback();
  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [recipients, setRecipients] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('admin_notification_settings')
      .select('recipients,enabled,kinds,last_checked_at,last_error').single();
    setFailed(Boolean(error));
    if (!data) return;
    setSettings(data as NotificationSettings);
    setRecipients((data.recipients as string[]).join('\n'));
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!settings) return <section className="ledger-panel"><h2 className="ledger-heading">Notifikasi lewat email</h2>
    <p role={failed ? 'alert' : undefined} className="mt-3 text-sm">{failed ? 'Pengaturan gagal dimuat. ' + setupHelp : 'Memuat pengaturan...'}</p></section>;

  const running = settings.last_checked_at !== null && Date.now() - new Date(settings.last_checked_at).getTime() < 20 * 60_000;

  async function save(current: NotificationSettings) {
    const { error, status } = await supabase.rpc('save_admin_notification_settings', {
      new_recipients: recipients.split(/[\s,;]+/).filter(Boolean), new_enabled: current.enabled, new_kinds: current.kinds,
    });
    if (!error) return true;
    const message = error.code === '22023' ? error.message + '.'
      : status === 401 || status === 403 ? 'Sesi admin perlu diperbarui. Masuk kembali, lalu coba simpan.'
      : status === 0 ? 'Koneksi ke server terputus. Coba simpan lagi setelah tersambung.'
      : error.code ? `Server menolak perubahan pengaturan (kode ${error.code}).`
      : 'Pengaturan belum bisa disimpan. Coba lagi.';
    void feedback.alert(message, 'Pengaturan belum tersimpan');
    return false;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    setNotice('');
    if (await save(settings)) {
      await load();
      setNotice(settings.enabled ? 'Pengaturan tersimpan. Email dikirim paling lambat 5 menit setelah ada notifikasi.' : 'Pengaturan tersimpan. Email dimatikan.');
    }
    setBusy(false);
  }

  async function sendTest() {
    if (!settings) return;
    setBusy(true);
    setNotice('');
    if (await save(settings)) {
      const { error } = await supabase.rpc('request_test_notification');
      await load();
      if (error) void feedback.alert('Email percobaan belum bisa dibuat. Periksa koneksi, lalu coba lagi.');
      else setNotice(running ? 'Email percobaan akan tiba dalam 5 menit. Periksa juga folder Spam.' : 'Email percobaan sudah diantrekan, tetapi pengirim email belum berjalan.');
    }
    setBusy(false);
  }

  return <section className="ledger-panel" aria-labelledby="email-settings-title">
    <h2 id="email-settings-title" className="ledger-heading">Notifikasi lewat email</h2>
    <p className="owner-subtitle">Admin tidak perlu membuka halaman ini terus-menerus. Notifikasi yang berdekatan digabung menjadi satu email.</p>
    <p className={'mt-4 text-sm ' + (running && !settings.last_error ? '' : 'text-rose-700')} role="status">
      {running ? `Pengirim email berjalan, terakhir diperiksa ${time(settings.last_checked_at!)}.`
        : settings.last_checked_at ? `Pengirim email berhenti sejak ${time(settings.last_checked_at)}. Periksa jadwal di Supabase.`
          : 'Pengirim email belum dipasang di Supabase. Notifikasi di halaman ini tetap berfungsi.'}
      {settings.last_error && ` Masalah terakhir: ${settings.last_error}`}
    </p>
    <form onSubmit={submit} className="mt-5 space-y-5">
      <label className="flex items-center gap-3 text-[15px] font-semibold"><input type="checkbox" className="h-4 w-4 accent-ledger-accent" checked={settings.enabled}
        onChange={event => setSettings({ ...settings, enabled: event.target.checked })} />Kirim notifikasi ke email</label>
      <label className="grid gap-1 text-[15px] font-semibold">Alamat email penerima
        <textarea rows={2} value={recipients} onChange={event => setRecipients(event.target.value)} spellCheck={false} autoCapitalize="none" inputMode="email"
          placeholder="nama@gmail.com" className="owner-control w-full max-w-md" />
        <span className="text-sm font-normal text-gray-700">Maksimal 5 alamat, satu per baris.</span>
      </label>
      <fieldset><legend className="text-[15px] font-semibold">Kirim email untuk</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">{notificationKinds.map(kind => <label key={kind.id} className="flex items-start gap-3 text-[15px]">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-ledger-accent" checked={settings.kinds.includes(kind.id)}
            onChange={event => setSettings({ ...settings, kinds: event.target.checked ? [...settings.kinds, kind.id] : settings.kinds.filter(id => id !== kind.id) })} />
          <span>{kind.label}<span className="block text-sm text-gray-700">{kind.help}</span></span></label>)}</div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="owner-control owner-control-primary" disabled={busy}>Simpan</button>
        <button type="button" className="owner-control" disabled={busy || !recipients.trim()} onClick={() => void sendTest()}>Simpan dan kirim email percobaan</button>
      </div>
      <p role="status" className="text-sm">{notice}</p>
    </form>
    {feedback.dialog}
  </section>;
}

export default function Notifications() {
  return <div className="owner-page space-y-5 pb-12">
    <header><h1>Notifikasi</h1><p className="owner-subtitle">Pesanan dan stok yang membutuhkan tindakan.</p></header>
    <NotificationList />
    <EmailSettings />
  </div>;
}
