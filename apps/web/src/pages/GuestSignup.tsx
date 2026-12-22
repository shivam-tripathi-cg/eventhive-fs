import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Calendar, KeyRound, Mail, Phone, User } from 'lucide-react';
import { isValidCode, isValidDob, isValidEmail, isValidName, isValidPhone, normalizeEmail, passwordProblem } from '@eventhive/shared';
import { callAccount } from '../account';
import { supabase } from '../supabase';
import { useSession } from '../session';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, PasswordField, inputCls, linkCls, primaryBtn, useCooldown } from '../components/ui';
import { signupTabs } from './Signup';

export function GuestSignupPage() {
  const navigate = useNavigate();
  const { status, profile } = useSession();
  const captcha = useCaptcha();
  const [cooldown, setCooldown] = useCooldown();
  const [d, setD] = useState({ fullName: '', email: '', phone: '', dateOfBirth: '', gender: '' });
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;
  const set = (k: keyof typeof d, v: string) => { setError(null); setD((p) => ({ ...p, [k]: v })); };
  const payload = { ...d, email: normalizeEmail(d.email) };

  function detailsProblem(): string | null {
    if (!isValidName(d.fullName)) return 'Enter your full name.';
    if (!isValidEmail(payload.email)) return 'Enter a valid email.';
    if (!isValidPhone(d.phone)) return 'Enter a valid phone number.';
    if (!isValidDob(d.dateOfBirth)) return 'Enter a valid date of birth.';
    if (!d.gender) return 'Select your gender.';
    return null;
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    const problem = detailsProblem();
    if (problem) return setError({ code: 'invalid', message: problem });
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('guest-start', payload, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r);
    setCooldown(r.wait ?? 60);
    setStep('code');
  }

  async function finish(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, { email: payload.email });
    if (!isValidCode(code)) return setError({ code: 'invalid', message: 'Enter the 6-digit code from your email.' });
    if (problem) return setError({ code: 'weak_password', message: problem });
    if (password !== confirm) return setError({ code: 'invalid', message: 'The two passwords do not match.' });
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('guest-finish', { ...payload, code, password }, captcha.token);
    captcha.renew();
    if (!r.ok) {
      setBusy(false);
      return setError(r);
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: payload.email, password });
    setBusy(false);
    await navigate({ to: signInError ? '/login' : '/profile' });
  }

  const failure = error && <Alert kind="error">{error.message}</Alert>;

  return (
    <AuthShell title="Create a guest account" subtitle="For visitors who are not students or faculty of the university." tabs={signupTabs('guest')}>
      {step === 'details' ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          {failure}
          <Field icon={User} label="Full name"><input value={d.fullName} onChange={(e) => set('fullName', e.target.value)} className={inputCls} autoComplete="name" required /></Field>
          <Field icon={Mail} label="Email" hint="We send a one-time code here. You also log in with it.">
            <input type="email" value={d.email} onChange={(e) => set('email', e.target.value)} className={inputCls} autoComplete="email" required />
          </Field>
          <Field icon={Phone} label="Phone number"><input value={d.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} autoComplete="tel" inputMode="tel" required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field icon={Calendar} label="Date of birth"><input type="date" value={d.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} className={inputCls} autoComplete="bday" required /></Field>
            <Field icon={User} label="Gender">
              <select value={d.gender} onChange={(e) => set('gender', e.target.value)} className={inputCls} required>
                <option value="">Select</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
              </select>
            </Field>
          </div>
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Sending…' : 'Send code'}</button>
        </form>
      ) : (
        <form onSubmit={finish} className="space-y-4" noValidate>
          <Alert kind="ok">If this email can be used, a 6-digit code is on its way to <b>{payload.email}</b>. It works for 10 minutes.</Alert>
          {failure}
          <Field icon={KeyRound} label="Code from the email">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} font-mono tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
          </Field>
          <PasswordField label="Choose a password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters. A few unrelated words work well." />
          <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Creating account…' : 'Create account'}</button>
          <div className="flex justify-between text-xs">
            <button type="button" className={linkCls} onClick={() => { setStep('details'); setCode(''); setError(null); }}>Change details</button>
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
