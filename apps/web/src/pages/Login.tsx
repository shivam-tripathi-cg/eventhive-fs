import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { grLoginEmail } from '@eventhive/shared';
import { callAccount } from '../account';
import { supabase } from '../supabase';
import { useSession } from '../session';
import { useSignInThenProfile } from '../hooks';
import { CodeForm } from '../components/CodeForm';
import { GrStep, type GrOutcome } from '../components/GrStep';
import { Alert, AuthShell, PasswordField, linkCls, primaryBtn } from '../components/ui';

type Step =
  | { name: 'who' }
  | { name: 'password'; loginEmail: string; label: string }
  | { name: 'code'; gr: string; masked: string; wait: number };

function PasswordStep({ loginEmail, label, onBack }: { loginEmail: string; label: string; onBack: () => void }) {
  const navigate = useNavigate();
  const { profileLoading } = useSession();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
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
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="flex items-center justify-between rounded-xl bg-paper border border-line px-3 py-2 text-sm">
        <span className="font-semibold break-all">{label}</span>
        <button type="button" className={`${linkCls} text-xs`} onClick={onBack}>Change</button>
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      <PasswordField label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
      <button type="submit" disabled={busy || profileLoading} className={primaryBtn}>
        {busy ? 'Please wait…' : 'Log in'} <ArrowRight className="w-4 h-4" />
      </button>
      <Link to="/forgot-password" className={`${linkCls} text-xs block`}>Forgot password?</Link>
    </form>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { status, profile } = useSession();
  const signIn = useSignInThenProfile();
  const [step, setStep] = useState<Step>({ name: 'who' });

  if (status === 'in' && profile) return <Navigate to="/profile" />;

  function onOutcome(o: GrOutcome) {
    if (o.kind === 'account') setStep({ name: 'password', loginEmail: grLoginEmail(o.gr), label: `GR number ${o.gr}` });
    else if (o.kind === 'email') setStep({ name: 'password', loginEmail: o.email, label: o.email });
    else if (o.kind === 'code') setStep({ name: 'code', gr: o.gr, masked: o.masked, wait: o.wait });
    // Not on the university list: open the create-account page with the GR number filled in.
    else void navigate({ to: '/create-account', search: { gr: o.gr } });
  }

  const subtitle = step.name === 'code' ? 'You are on the university list. Finish creating your account.' : 'Log in to book passes and see your registrations.';

  return (
    <AuthShell title={step.name === 'code' ? 'Create your account' : 'Welcome back'} subtitle={subtitle}>
      {step.name === 'who' && <GrStep allowEmail onOutcome={onOutcome} />}
      {step.name === 'password' && <PasswordStep loginEmail={step.loginEmail} label={step.label} onBack={() => setStep({ name: 'who' })} />}
      {step.name === 'code' && (
        <CodeForm
          notice={<>We sent a 6-digit code to <b>{step.masked}</b>. It works for 10 minutes.</>}
          about={{ gr: step.gr }}
          initialWait={step.wait}
          finish={({ code, password, captcha }) => callAccount('signup-finish', { gr: step.gr, code, password }, captcha)}
          resend={(captcha) => callAccount('signup-start', { gr: step.gr }, captcha)}
          backLabel="Change GR number"
          onBack={() => setStep({ name: 'who' })}
          onDone={(password) => signIn(grLoginEmail(step.gr), password)}
        />
      )}
      {step.name === 'who' && (
        <p className="text-xs text-neutral-500 text-center">
          Guest and no GR number? <Link to="/guest-signup" className={linkCls}>Create a guest account</Link>
        </p>
      )}
    </AuthShell>
  );
}
