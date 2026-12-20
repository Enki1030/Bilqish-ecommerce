import { Outlet, useLocation } from 'react-router-dom';
import Sidebar, { AdminNav, SignOutButton } from './Sidebar';
import { navItems } from './adminNavigation';

export default function Layout() {
  const { pathname } = useLocation();
  const section = navItems.find(({ to }) => pathname === to || pathname.startsWith(to + '/'));
  const title = section?.label ?? 'Admin';

  return (
    <div className="admin-shell owner-shell">
      <a href="#admin-main" className="admin-skip">Lewati ke konten</a>
      <aside className="admin-sidebar"><Sidebar /></aside>
      <div className="min-w-0">
        <header className="admin-topbar">
          <p>Ruang kerja <span aria-hidden="true">/</span> <strong>{title}</strong></p>
          <SignOutButton className="owner-mobile-logout ledger-button ledger-icon" />
        </header>
        <main id="admin-main" tabIndex={-1} className="admin-main"><Outlet /></main>
      </div>
      <AdminNav mobile />
    </div>
  );
}
