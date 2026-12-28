import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export type NotificationKind = 'new_order' | 'late_order' | 'order_issue' | 'low_stock';
export type AdminNotification = { id: number; kind: NotificationKind; title: string; body: string; link: string;
  created_at: string; read_at: string | null; resolved_at: string | null; email_status: 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' };
export type NotificationSettings = { recipients: string[]; enabled: boolean; kinds: NotificationKind[];
  last_checked_at: string | null; last_error: string | null };

export const notificationKinds: { id: NotificationKind; label: string; help: string }[] = [
  { id: 'new_order', label: 'Pesanan baru', help: 'Pesanan yang sudah dibayar dan siap diproses.' },
  { id: 'late_order', label: 'Pesanan terlambat', help: 'Belum diproses atau dikirim setelah 24 jam.' },
  { id: 'order_issue', label: 'Pesanan bermasalah', help: 'Pengiriman, retur, atau pembayaran yang perlu diperiksa.' },
  { id: 'low_stock', label: 'Stok menipis atau habis', help: 'Termasuk ukuran yang habis.' },
];

export const notificationsChanged = 'ballqish:notifications';

/** Mencocokkan notifikasi dengan keadaan toko, lalu mengembalikan jumlah yang aktif dan belum dibaca. */
export async function countUnread(refresh: boolean): Promise<number> {
  if (refresh) {
    const { error } = await supabase.rpc('refresh_admin_notifications');
    if (error) throw error;
  }
  const { count, error } = await supabase.from('admin_notifications').select('id', { count: 'exact', head: true })
    .is('read_at', null).is('resolved_at', null).neq('kind', 'test');
  if (error) throw error;
  return count ?? 0;
}

/** Dipasang sekali di Layout. Memeriksa keadaan toko tiap 5 menit selama tab terlihat. */
export function useUnreadNotifications() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let active = true;
    const load = (refresh: boolean) => {
      if (document.visibilityState !== 'visible') return;
      // Kegagalan ditampilkan di halaman Notifikasi. Lencana cukup menyimpan angka terakhir.
      void countUnread(refresh).then(count => { if (active) setUnread(count); }).catch(() => {});
    };
    const recount = () => load(false);
    load(true);
    const timer = setInterval(() => load(true), 5 * 60_000);
    window.addEventListener(notificationsChanged, recount);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(notificationsChanged, recount);
    };
  }, []);
  return unread;
}
