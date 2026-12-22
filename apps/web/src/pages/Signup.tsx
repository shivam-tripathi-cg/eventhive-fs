import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Hash, KeyRound } from 'lucide-react';
import { grLoginEmail, isValidCode, isValidGr, normalizeGr, passwordProblem } from '@eventhive/shared';
import { callAccount } from '../account';
import { supabase } from '../supabase';
import { useSession } from '../session';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, PasswordField, inputCls, linkCls, primaryBtn, useCooldown } from '../components/ui';

export const signupTabs = (active: 'registry' | 'guest') => [
  { to: '/signup', label: 'Student or faculty', active: active === 'registry' },
  { to: '/guest-signup', label: 'Guest', active: active === 'guest' },
];

export function SignupPage() {
  const navigate = useNavigate();
  const { status, profile } = useSession();
  const captcha = useCaptcha();
  const [cooldown, setCooldown] = useCooldown();
  const [gr, setGr] = useState('');
  const [maskedEmail, setMaskedEmail] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!isValidGr(gr)) return setError({ code: 'invalid', message: 'GR number must be exactly 6 digits.' });
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('signup-start', { gr: normalizeGr(gr) }, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r);
    setMaskedEmail(r.email ?? '');
    setCooldown(r.wait ?? 60);
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, { gr: normalizeGr(gr) });
    if (!isValidCode(code)) return setError({ code: 'invalid', message: 'Enter the 6-digit code from your email.' });
    if (problem) return setError({ code: 'weak_password', message: problem });
    if (password !== confirm) return setError({ code: 'invalid', message: 'The two passwords do not match.' });
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('signup-finish', { gr: normalizeGr(gr), code, password }, captcha.token);
    captcha.renew();
    if (!r.ok) {
      setBusy(false);
      return setError(r);
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: grLoginEmail(gr), password });
    setBusy(false);
    await navigate({ to: signInError ? '/login' : '/profile' });
  }

  const failure = error && (
    <Alert kind="error">
      {error.message}
      {error.code === 'not_found' && (
        <span className="block mt-1.5 font-normal">
          Not listed yet? <Link to="/request-verification" search={{ gr: normalizeGr(gr) }} className={linkCls}>Ask the university to add you</Link>.
        </span>
      )}
      {error.code === 'claimed' && (
        <span className="block mt-1.5 font-normal">
          <Link to="/login" className={linkCls}>Log in</Link> or <Link to="/forgot-password" className={linkCls}>reset your password</Link>.
        </span>
      )}
    </Alert>
  );

  return (
    <AuthShell title="Create your account" subtitle="Students and faculty sign up with their GR number." tabs={signupTabs('registry')}>
      {!maskedEmail ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          {failure}
          <Field icon={Hash} label="GR number" hint="We send a one-time code to the email the university has on record.">
            <input value={gr} onChange={(e) => setGr(e.target.value)} className={`${inputCls} font-mono`} inputMode="numeric" autoComplete="off" maxLength={10} required />
          </Field>
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Sending…' : 'Send code'}</button>
        </form>
      ) : (
        <form onSubmit={finish} className="space-y-4" noValidate>
          <Alert kind="ok">We sent a 6-digit code to <b>{maskedEmail}</b>. It works for 10 minutes.</Alert>
          {failure}
          <Field icon={KeyRound} label="Code from the email">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} font-mono tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </Field>
          <PasswordField label="Choose a password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters. A few unrelated words work well." />
          <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Creating account…' : 'Create account'}</button>
          <div className="flex justify-between text-xs">
            <button type="button" className={linkCls} onClick={() => { setMaskedEmail(null); setCode(''); setError(null); }}>Change GR number</button>
            <button type="button" className={`${linkCls} disabled:opacity-50 disabled:no-underline`} disabled={cooldown > 0 || busy || !captcha.token} onClick={() => void sendCode()}>
              {cooldown > 0 ? `Send again in ${cooldown}s` : 'Send code again'}
            </button>
          </div>
        </form>
      )}
      <p className="text-xs text-neutral-500 text-center">Already have an account? <Link to="/login" className={linkCls}>Log in</Link></p>
    </AuthShell>
  );
}
