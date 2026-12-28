import { NavLink, Outlet, useLocation } from 'react-router-dom';
import Sidebar, { AdminNav, SignOutButton } from './Sidebar';
import { navItems } from './adminNavigation';
import FigCraftIcon from './FigCraftIcon';
import NotificationBadge from './NotificationBadge';
import { useUnreadNotifications } from '../lib/notifications';

export default function Layout() {
  const { pathname } = useLocation();
  const unread = useUnreadNotifications();
  const section = navItems.find(({ to }) => pathname === to || pathname.startsWith(to + '/'));
  const title = section?.label ?? 'Admin';

  return (
    <div className="admin-shell owner-shell">
      <a href="#admin-main" className="admin-skip">Lewati ke konten</a>
      <aside className="admin-sidebar"><Sidebar unread={unread} /></aside>
      <div className="min-w-0">
        <header className="admin-topbar">
          <p>Ruang kerja <span aria-hidden="true">/</span> <strong>{title}</strong></p>
          <div className="flex items-center gap-2">
            {navItems.filter(item => item.secondary).map(({ to, label, icon }) => (
              <NavLink key={to} to={to} title={label} className="owner-mobile-logout ledger-button ledger-icon"><FigCraftIcon name={icon} />
                <span className="sr-only">{label}</span>{to === '/notifications' && <NotificationBadge count={unread} />}</NavLink>
            ))}
            <SignOutButton className="owner-mobile-logout ledger-button ledger-icon" />
          </div>
        </header>
        <main id="admin-main" tabIndex={-1} className="admin-main"><Outlet /></main>
      </div>
      <AdminNav mobile />
    </div>
  );
}
