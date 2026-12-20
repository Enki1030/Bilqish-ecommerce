import type { FigCraftIconName } from './FigCraftIcon';

export const navItems = [
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
  { to: '/products', label: 'Produk & Stok', icon: 'box' },
  { to: '/orders', label: 'Pesanan', icon: 'receipt' },
  { to: '/marketplace', label: 'Marketplace', icon: 'marketplace' },
  { to: '/blog', label: 'Blog & Artikel', shortLabel: 'Blog', icon: 'article' },
] satisfies { to: string; label: string; shortLabel?: string; icon: FigCraftIconName }[];
