import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from '@tanstack/react-router';
import { Lock } from 'lucide-react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { Brand } from '../components/Brand';
import { Loader } from '../components/Loader';

export function LoginPage() {
  const { state, refresh } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'loading') return <Loader text="Checking your session…" />;
  if (state.status === 'ready') return <Navigate to="/" />;
  if (state.status === 'needs_mfa_enroll' || state.status === 'needs_mfa_verify') return <Navigate to="/mfa" />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) {
      setError('Invalid email or password.');
      setBusy(false);
      return;
    }
    await refresh();
    setBusy(false);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-line rounded-3xl shadow-xl p-7">
        <Brand />
        <h1 className="font-serif text-2xl font-bold mt-6">Sign in</h1>
        <p className="text-sm text-neutral-500 mt-1">Admin access is by invitation only.</p>

        {state.status === 'not_staff' && (
          <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm px-3 py-2">
            This account does not have admin access.
          </p>
        )}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <label className="block text-sm font-semibold">
            Email
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-gold-700"
            />
          </label>
          <label className="block text-sm font-semibold">
            Password
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-gold-700"
            />
          </label>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 bg-gold-gradient text-white font-bold text-sm rounded-xl py-3 shadow-gold-glow disabled:opacity-60"
          >
            <Lock className="w-4 h-4" /> {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
