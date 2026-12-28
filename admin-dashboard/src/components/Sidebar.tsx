import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { navItems } from './adminNavigation';
import FigCraftIcon from './FigCraftIcon';
import NotificationBadge from './NotificationBadge';

export function AdminNav({ mobile = false, unread = 0 }: { mobile?: boolean; unread?: number }) {
  return (
    <nav aria-label="Navigasi admin" className={mobile ? 'owner-bottom-nav' : 'admin-nav'}>
      {navItems.filter(item => !mobile || !item.secondary).map(({ to, label, shortLabel, icon }) => (
        <NavLink key={to} to={to} className="admin-nav-link" title={label}>
          <FigCraftIcon name={icon} />
          <span className="admin-label">{mobile ? shortLabel ?? label : label}</span>
          {to === '/notifications' && <NotificationBadge count={unread} />}
        </NavLink>
      ))}
    </nav>
  );
}

export function SignOutButton({ className }: { className: string }) {
  const navigate = useNavigate();

  return (
    <button type="button" className={className} aria-label="Keluar" title="Keluar" onClick={async () => {
      await supabase.auth.signOut();
      navigate('/login');
    }}>
      <LogOut aria-hidden="true" size={18} strokeWidth={1.6} />
      <span className="admin-label">Keluar</span>
    </button>
  );
}

export default function Sidebar({ unread }: { unread: number }) {
  return (
    <div className="admin-navigation">
      <div className="admin-brand" aria-label="Ballqish">ballqish</div>
      <AdminNav unread={unread} />
      <div className="admin-nav-footer">
        <SignOutButton className="admin-nav-link w-full" />
      </div>
    </div>
  );
}
