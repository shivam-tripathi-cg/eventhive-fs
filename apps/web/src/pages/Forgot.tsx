import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { KeyRound, Mail } from 'lucide-react';
import { isValidCode, isValidEmail, isValidGr, normalizeEmail, normalizeGr, passwordProblem } from '@eventhive/shared';
import { callAccount } from '../account';
import { INVALID_EMAIL } from '../messages';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, PasswordField, inputCls, linkCls, primaryBtn, useCooldown } from '../components/ui';

export function ForgotPage() {
  const captcha = useCaptcha();
  const [cooldown, setCooldown] = useCooldown();
  const [identifier, setIdentifier] = useState('');
  const [step, setStep] = useState<'ask' | 'reset' | 'done'>('ask');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isGr = isValidGr(identifier);
  const target = isGr ? normalizeGr(identifier) : normalizeEmail(identifier);

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!isGr && !isValidEmail(target)) return setError(identifier.includes('@') ? INVALID_EMAIL : 'Enter your 6-digit GR number. Guests can use their email.');
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('reset-start', { identifier: target }, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setCooldown(r.wait ?? 60);
    setStep('reset');
  }

  async function reset(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, isGr ? { gr: target } : { email: target });
    if (!isValidCode(code)) return setError('Enter the 6-digit code from your email.');
    if (problem) return setError(problem);
    if (password !== confirm) return setError('The two passwords do not match.');
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('reset-finish', { identifier: target, code, password }, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setStep('done');
  }

  return (
    <AuthShell title="Reset your password" subtitle="We email a one-time code to the address on your account.">
      {step === 'done' ? (
        <>
          <Alert kind="ok">Your password has been changed. You have been logged out everywhere.</Alert>
          <Link to="/login" className={primaryBtn}>Log in</Link>
        </>
      ) : step === 'ask' ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          {error && <Alert kind="error">{error}</Alert>}
          <Field icon={Mail} label="GR number or email" hint="Students and faculty: your GR number. Guests: your email.">
            <input value={identifier} onChange={(e) => { setError(null); setIdentifier(e.target.value); }} className={inputCls} autoComplete="username" required />
          </Field>
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Sending…' : 'Send code'}</button>
        </form>
      ) : (
        <form onSubmit={reset} className="space-y-4" noValidate>
          <Alert kind="ok">Check your email for the 6-digit code. It works for 10 minutes.</Alert>
          {error && <Alert kind="error">{error}</Alert>}
          <Field icon={KeyRound} label="Code from the email">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} font-mono tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </Field>
          <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters." />
          <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Saving…' : 'Change password'}</button>
          <div className="flex justify-between text-xs">
            <button type="button" className={linkCls} onClick={() => { setStep('ask'); setCode(''); setError(null); }}>Start again</button>
            <button type="button" className={`${linkCls} disabled:opacity-50 disabled:no-underline`} disabled={cooldown > 0 || busy || !captcha.token} onClick={() => void sendCode()}>
              {cooldown > 0 ? `Send again in ${cooldown}s` : 'Send code again'}
            </button>
          </div>
        </form>
      )}
      <p className="text-xs text-neutral-500 text-center">Remembered it? <Link to="/login" className={linkCls}>Log in</Link></p>
    </AuthShell>
  );
}
