export default function NotificationBadge({ count }: { count: number }) {
  if (!count) return null;
  return <span className="admin-badge"><span aria-hidden="true">{count > 99 ? '99+' : count}</span>
    <span className="sr-only">, {count} notifikasi belum dibaca</span></span>;
}
