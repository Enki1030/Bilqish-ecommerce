import type { FigCraftIconName } from './FigCraftIcon';

// Menu sekunder tampil di sidebar, dan sebagai ikon di bilah atas pada ponsel.
type NavItem = { to: string; label: string; shortLabel?: string; icon: FigCraftIconName; secondary?: boolean };

export const navItems: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/products', label: 'Produk & Stok', icon: 'box' },
  { to: '/orders', label: 'Pesanan', icon: 'receipt' },
  { to: '/marketplace', label: 'Marketplace', icon: 'marketplace' },
  { to: '/blog', label: 'Blog & Artikel', shortLabel: 'Blog', icon: 'article' },
  { to: '/notifications', label: 'Notifikasi', icon: 'bell', secondary: true },
  { to: '/security', label: 'Keamanan', icon: 'shield', secondary: true },
];
