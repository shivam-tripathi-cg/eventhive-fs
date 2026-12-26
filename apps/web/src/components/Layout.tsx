import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useNavigate } from '@tanstack/react-router';
import { ChevronDown, LogIn, LogOut, Menu, User, X } from 'lucide-react';
import { usePublicSettings } from '../settings';
import { useSession } from '../session';
import { useEvents } from '../pages/Events';

const initials = (name: string) => name.split(' ').map((n) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();

function AccountMenu() {
  const { status, profile, signOut } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (status === 'loading') return <span className="w-24 h-9" aria-hidden />;
  if (status === 'out' || !profile) {
    return (
      <Link to="/login" className="px-4 py-2 rounded-full bg-gold-gradient text-white font-bold text-xs sm:text-sm shadow-gold-glow flex items-center gap-1.5 active:scale-95 transition-all">
        <LogIn className="w-3.5 h-3.5" /> Log in
      </Link>
    );
  }
  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen(!open)} aria-label="Account menu" aria-expanded={open}
        className="flex items-center gap-2 pl-1 pr-2 sm:pr-3 py-1 rounded-full border border-line hover:border-gold-700 bg-white shadow-sm transition-all"
      >
        <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-br from-gold-300 to-gold-500 flex items-center justify-center text-[#745c00] font-bold text-xs">
          {initials(profile.full_name)}
        </span>
        <span className="hidden sm:block text-left text-xs">
          <span className="block font-semibold leading-tight max-w-[110px] truncate">{profile.full_name}</span>
          <span className="block text-[10px] text-[#15803d] font-bold capitalize">{profile.account_type}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-neutral-400" />
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-60 bg-white border border-line rounded-2xl shadow-2xl p-2 z-50 space-y-1">
          <div className="p-3 bg-paper rounded-xl border border-[#f4f3ef] mb-1">
            <div className="font-bold text-xs truncate">{profile.full_name}</div>
            <div className="text-[10px] font-mono text-neutral-500 truncate">{profile.gr_number ?? profile.email}</div>
          </div>
          <Link to="/profile" onClick={() => setOpen(false)} className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#2d2d34] hover:bg-[#f4f3ef] hover:text-gold-700">
            <User className="w-4 h-4 text-neutral-400" /> Profile
          </Link>
          <button
            onClick={async () => { setOpen(false); await signOut(); await navigate({ to: '/' }); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 text-left"
          >
            <LogOut className="w-4 h-4 text-rose-500" /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const s = usePublicSettings().data;
  const [menu, setMenu] = useState(false);
  const featured = useEvents().data?.featured;
  const link = 'px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-full transition-all';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 bg-white/80 backdrop-blur-xl border-b border-line/80 shadow-[0_4px_24px_-4px_rgba(0,0,0,0.04)]">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between">
          <Link to="/" className="group flex items-center gap-2.5">
            {s?.logo_url ? (
              <img src={s.logo_url} alt={s.brand_name} className="h-9 w-auto" />
            ) : (
              <span className="w-9 h-9 rounded-xl bg-gold-gradient shadow-gold-glow flex items-center justify-center font-serif font-bold text-white text-lg">
                {(s?.brand_name ?? 'E').slice(0, 1)}
              </span>
            )}
            <span className="flex flex-col leading-tight">
              <span className="font-serif text-lg sm:text-xl font-bold tracking-tight group-hover:text-gold-700 transition-colors">{s?.brand_name ?? 'EventHive'}</span>
              {s?.university_name && <span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-[0.14em] text-gold-700">{s.university_name}</span>}
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1.5" aria-label="Main">
            <Link to="/" activeOptions={{ exact: true }} className={`${link} text-[#2d2d34] hover:text-gold-700 hover:bg-[#f4f3ef]`} activeProps={{ className: `${link} bg-gold-gradient text-white shadow-gold-glow` }}>Home</Link>
            <Link to="/explore" className={`${link} text-[#2d2d34] hover:text-gold-700 hover:bg-[#f4f3ef]`} activeProps={{ className: `${link} bg-gold-gradient text-white shadow-gold-glow` }}>Explore</Link>
            {featured && <Link to="/events/$slug" params={{ slug: featured.slug }} className={`${link} text-gold-700 hover:bg-[#f4f3ef]`}>Trending</Link>}
          </nav>

          <div className="flex items-center gap-2">
            <AccountMenu />
            <button onClick={() => setMenu(!menu)} aria-label="Toggle navigation menu" className="md:hidden w-9 h-9 rounded-xl border border-line flex items-center justify-center hover:bg-[#f4f3ef]">
              {menu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
        {menu && (
          <div className="md:hidden border-t border-line/80 bg-white/95 px-4 pt-3 pb-5 space-y-1.5">
            <Link to="/" onClick={() => setMenu(false)} className="block px-4 py-2.5 rounded-xl text-sm font-semibold text-[#2d2d34] hover:bg-[#f4f3ef]">Home</Link>
            <Link to="/explore" onClick={() => setMenu(false)} className="block px-4 py-2.5 rounded-xl text-sm font-semibold text-[#2d2d34] hover:bg-[#f4f3ef]">Explore</Link>
            {featured && <Link to="/events/$slug" params={{ slug: featured.slug }} onClick={() => setMenu(false)} className="block px-4 py-2.5 rounded-xl text-sm font-semibold text-gold-700">Trending</Link>}
          </div>
        )}
      </header>

      <main className="flex-1 flex flex-col"><Outlet /></main>

      <footer className="border-t border-line px-6 py-6 text-center text-xs text-neutral-500">
        {s?.university_name && <div className="font-semibold text-neutral-700">{s.brand_name} · {s.university_name}</div>}
        {(s?.support_email || s?.helpline) && (
          <div className="mt-1">
            {s.support_email && <a className="hover:underline" href={`mailto:${s.support_email}`}>{s.support_email}</a>}
            {s.support_email && s.helpline && ' · '}
            {s.helpline && <span>{s.helpline}</span>}
          </div>
        )}
      </footer>
    </div>
  );
}
