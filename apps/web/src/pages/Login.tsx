import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { ArrowRight, Mail } from 'lucide-react';
import { grLoginEmail, isValidEmail, isValidGr, normalizeEmail } from '@eventhive/shared';
import { supabase } from '../supabase';
import { useSession } from '../session';
import { Alert, AuthShell, Field, PasswordField, inputCls, linkCls, primaryBtn } from '../components/ui';

export function LoginPage() {
  const navigate = useNavigate();
  const { status, profile, profileLoading } = useSession();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const gr = isValidGr(identifier);
    const email = normalizeEmail(identifier);
    if (!gr && !isValidEmail(email)) return setError('Enter your 6-digit GR number. Guests can use their email.');
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: gr ? grLoginEmail(identifier) : email, password });
    if (err) {
      setBusy(false);
      if (err.code === 'user_banned') return setError('This account has been disabled. Please contact support.');
      if (err.status === 429 || err.code === 'over_request_rate_limit') return setError('Too many attempts from this network. Wait a minute and try again.');
      if (err.code === 'invalid_credentials') return setError('GR number, email or password is incorrect.');
      return setError('Could not log in right now. Please try again.');
    }
    // A login that is not an EventHive user (for example an admin) does not belong on this site.
    const { data: row } = await supabase.from('profiles').select('user_id, is_active, blocked_at').eq('user_id', data.user.id).maybeSingle();
    if (!row || !row.is_active || row.blocked_at) {
      await supabase.auth.signOut();
      setBusy(false);
      return setError(row ? 'This account has been disabled. Please contact support.' : 'This login is not a user account. Admins sign in on the admin site.');
    }
    await navigate({ to: '/profile' });
  }

  return (
    <AuthShell title="Welcome back" subtitle="Log in to book passes and see your registrations.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert kind="error">{error}</Alert>}
        <Field icon={Mail} label="GR number or email" hint="Students and faculty: use your 6-digit GR number. Guests: use your email.">
          <input value={identifier} onChange={(e) => setIdentifier(e.target.value)} className={inputCls} autoComplete="username" inputMode="text" required />
        </Field>
        <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        <button type="submit" disabled={busy || profileLoading} className={primaryBtn}>
          {busy ? 'Please wait…' : 'Log in'} <ArrowRight className="w-4 h-4" />
        </button>
      </form>
      <div className="flex flex-wrap justify-between gap-2 text-xs">
        <Link to="/forgot-password" className={linkCls}>Forgot password?</Link>
        <span className="text-neutral-500">New here? <Link to="/signup" className={linkCls}>Create an account</Link></span>
      </div>
    </AuthShell>
  );
}
