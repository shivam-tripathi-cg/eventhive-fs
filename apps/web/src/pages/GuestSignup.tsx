import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate } from '@tanstack/react-router';
import { Calendar, Mail, Phone, User } from 'lucide-react';
import { isValidDob, isValidEmail, isValidName, isValidPhone, normalizeEmail } from '@eventhive/shared';
import { callAccount } from '../account';
import { useSession } from '../session';
import { useSignInThenProfile } from '../hooks';
import { INVALID_EMAIL } from '../messages';
import { CodeForm } from '../components/CodeForm';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, inputCls, linkCls, primaryBtn } from '../components/ui';
import { signupTabs } from './Signup';

export function GuestSignupPage() {
  const { status, profile } = useSession();
  const signIn = useSignInThenProfile();
  const captcha = useCaptcha();
  const [d, setD] = useState({ fullName: '', email: '', phone: '', dateOfBirth: '', gender: '' });
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [wait, setWait] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;
  const set = (k: keyof typeof d, v: string) => { setError(null); setD((p) => ({ ...p, [k]: v })); };
  const payload = { ...d, email: normalizeEmail(d.email) };

  function detailsProblem(): { code: string; message: string } | null {
    if (!isValidName(d.fullName)) return { code: 'invalid', message: 'Enter your full name.' };
    if (!isValidEmail(payload.email)) return { code: 'invalid_email', message: INVALID_EMAIL };
    if (!isValidPhone(d.phone)) return { code: 'invalid', message: 'Enter a valid phone number.' };
    if (!isValidDob(d.dateOfBirth)) return { code: 'invalid', message: 'Enter a valid date of birth.' };
    if (!d.gender) return { code: 'invalid', message: 'Select your gender.' };
    return null;
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    const problem = detailsProblem();
    if (problem) return setError(problem);
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('guest-start', payload, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r);
    setWait(r.wait ?? 60);
    setStep('code');
  }

  const emailError = error?.code === 'invalid_email' ? error.message : null;
  const failure = error && error.code !== 'invalid_email' && <Alert kind="error">{error.message}</Alert>;

  return (
    <AuthShell title="Create a guest account" subtitle="For visitors who are not students or faculty of the university." tabs={signupTabs('guest')}>
      {step === 'details' ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          {failure}
          <Field icon={User} label="Full name"><input value={d.fullName} onChange={(e) => set('fullName', e.target.value)} className={inputCls} autoComplete="name" required /></Field>
          <Field icon={Mail} label="Email" error={emailError} hint="We send a one-time code here. You also log in with it.">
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
        <CodeForm
          notice={<>Check your email (<b>{payload.email}</b>) for a 6-digit code. It works for 10 minutes.</>}
          about={{ email: payload.email }}
          initialWait={wait}
          finish={({ code, password, captcha: token }) => callAccount('guest-finish', { ...payload, code, password }, token)}
          resend={(token) => callAccount('guest-start', payload, token)}
          backLabel="Change details"
          onBack={() => setStep('details')}
          onDone={(password) => signIn(payload.email, password)}
        />
      )}
      <p className="text-xs text-neutral-500 text-center">Already have an account? <Link to="/login" className={linkCls}>Log in</Link></p>
    </AuthShell>
  );
}
