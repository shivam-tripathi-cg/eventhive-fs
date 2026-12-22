import { useEffect, useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { usePublicSettings } from '../settings';

export const inputCls =
  'w-full pl-10 pr-3 py-2.5 text-sm border border-line rounded-xl bg-white outline-none focus:border-gold-700 disabled:bg-neutral-100 disabled:text-neutral-500';
/** For text areas, which have no icon on the left. */
export const plainInputCls =
  'w-full px-3.5 py-2.5 text-sm border border-line rounded-xl bg-white outline-none focus:border-gold-700';
export const primaryBtn =
  'w-full flex items-center justify-center gap-2 bg-gold-gradient text-white py-3 rounded-xl text-xs font-bold uppercase tracking-wider shadow-gold-glow disabled:opacity-60';
export const darkBtn =
  'w-full flex items-center justify-center gap-2 bg-ink text-white py-3 rounded-xl text-xs font-bold uppercase tracking-wider disabled:opacity-60';
export const linkCls = 'font-semibold text-gold-700 hover:underline';

type Icon = ComponentType<{ className?: string }>;

export function Field({ icon: IconComp, label, error, hint, children }: { icon: Icon; label: string; error?: string | null; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-ink mb-1.5">{label}</span>
      <span className="relative block">
        <IconComp className="w-4 h-4 text-gold-700 absolute left-3 top-1/2 -translate-y-1/2" />
        {children}
      </span>
      {hint && <span className="block mt-1 text-[11px] text-neutral-500">{hint}</span>}
      {error && <span className="block mt-1 text-[11px] font-semibold text-red-600">{error}</span>}
    </label>
  );
}

export function PasswordField({ label, value, onChange, autoComplete, hint, error }: {
  label: string; value: string; onChange: (v: string) => void; autoComplete: 'current-password' | 'new-password'; hint?: string; error?: string | null;
}) {
  const [show, setShow] = useState(false);
  return (
    <Field icon={Lock} label={label} hint={hint} error={error}>
      <input
        type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete} className={`${inputCls} pr-10`} required
      />
      <button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500">
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </Field>
  );
}

export function Alert({ kind, children }: { kind: 'error' | 'ok' | 'info'; children: ReactNode }) {
  const tone = { error: 'border-red-200 bg-red-50 text-red-700', ok: 'border-emerald-200 bg-emerald-50 text-emerald-800', info: 'border-amber-200 bg-amber-50 text-amber-900' }[kind];
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`p-3 rounded-xl border text-xs font-semibold ${tone}`}>{children}</div>;
}

/** The card used by every sign-in screen: dark header with the university name, white body. */
export function AuthShell({ title, subtitle, tabs, children }: {
  title: string; subtitle?: string; tabs?: { to: string; label: string; active: boolean }[]; children: ReactNode;
}) {
  const settings = usePublicSettings().data;
  return (
    <div className="flex items-center justify-center px-4 py-10 sm:py-14">
      <div className="w-full max-w-lg bg-white border border-line rounded-3xl shadow-xl overflow-hidden">
        <div className="bg-ink text-white p-6 relative overflow-hidden">
          <div className="absolute -right-10 -top-10 w-40 h-40 rounded-full bg-gold-gradient opacity-20 blur-2xl" />
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-gold-300">
            <ShieldCheck className="w-4 h-4" /> {settings?.university_name ? `${settings.university_name} • ` : ''}Secure access
          </div>
          <h1 className="font-serif text-2xl font-bold mt-2">{title}</h1>
          {subtitle && <p className="text-xs text-neutral-400 mt-1">{subtitle}</p>}
        </div>
        {tabs && (
          <div className="grid grid-cols-2 border-b border-line">
            {tabs.map((t) => (
              <Link
                key={t.to} to={t.to} aria-current={t.active ? 'page' : undefined}
                className={`py-3 text-center text-xs font-bold uppercase tracking-wider transition-colors ${t.active ? 'text-gold-700 border-b-2 border-gold-700 bg-[#fdfaf0]' : 'text-[#62626e] hover:text-ink'}`}
              >
                {t.label}
              </Link>
            ))}
          </div>
        )}
        <div className="p-6 space-y-4">{children}</div>
      </div>
    </div>
  );
}

/** Counts down from a number of seconds. Used for "send the code again". */
export function useCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft] as const;
}
