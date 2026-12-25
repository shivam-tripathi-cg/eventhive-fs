import { Link, Outlet } from '@tanstack/react-router';
import { GraduationCap, CalendarDays, LayoutDashboard, ListChecks, LogOut, Settings, ShieldCheck, UserCheck, Users } from 'lucide-react';
import { useAuth } from '../auth';
import { Brand } from './Brand';

const nav = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, perm: null },
  { to: '/events', label: 'Events', icon: CalendarDays, perm: 'events.manage' },
  { to: '/students', label: 'Students', icon: GraduationCap, perm: 'students.manage' },
  { to: '/requests', label: 'Requests', icon: UserCheck, perm: 'students.manage' },
  { to: '/users', label: 'Users', icon: Users, perm: 'users.manage' },
  { to: '/lists', label: 'Programs', icon: ListChecks, perm: 'students.manage' },
  { to: '/settings', label: 'Site settings', icon: Settings, perm: 'content.manage' },
  { to: '/security', label: 'Security', icon: ShieldCheck, perm: null },
] as const;

export function Shell() {
  const { state, signOut } = useAuth();
  const email = state.status === 'ready' ? state.email : '';
  const role = state.status === 'ready' ? state.access.role : null;
  const perms = state.status === 'ready' ? state.access.permissions : [];
  const visibleNav = nav.filter((n) => n.perm === null || perms.includes(n.perm));

  return (
    <div className="min-h-screen md:flex">
      <aside className="md:w-64 md:min-h-screen bg-ink text-white p-5 flex md:flex-col gap-4 md:gap-8 items-center md:items-stretch justify-between">
        <Brand light />
        <nav className="flex md:flex-col gap-1 overflow-x-auto">
          {visibleNav.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: to === '/' }}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold text-neutral-300 hover:text-white hover:bg-white/10 transition-colors"
              activeProps={{ className: 'bg-white/10 !text-gold-300' }}
            >
              <Icon className="w-4 h-4" />
              <span className="whitespace-nowrap">{label}</span>
            </Link>
          ))}
        </nav>
        <div className="hidden md:block mt-auto text-xs text-neutral-400 break-all">
          <div className="font-semibold text-neutral-200">{email}</div>
          <div className="capitalize">{role?.replace('_', ' ')}</div>
        </div>
      </aside>

      <div className="flex-1 min-w-0">
        <header className="flex items-center justify-end gap-3 px-6 py-4 border-b border-line bg-white">
          <span className="md:hidden text-xs text-neutral-500 truncate">{email}</span>
          <button
            onClick={() => void signOut()}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-line text-sm font-semibold hover:bg-neutral-50"
          >
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        </header>
        <main className="p-6 max-w-5xl">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
