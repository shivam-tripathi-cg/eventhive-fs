import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useSearch } from '@tanstack/react-router';
import { Calendar, GraduationCap, Hash, Mail, Phone, User } from 'lucide-react';
import { ageFromDob, grLoginEmail, isValidDob, isValidEmail, isValidGr, isValidName, isValidPhone, normalizeEmail, normalizeGr } from '@eventhive/shared';
import { callAccount } from '../account';
import { useSession } from '../session';
import { useSignInThenProfile } from '../hooks';
import { INVALID_EMAIL } from '../messages';
import { usePrograms } from '../settings';
import { CodeForm } from '../components/CodeForm';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, inputCls, linkCls, primaryBtn } from '../components/ui';

/** Opened automatically when a GR number is not on the university list: the person tells us who they are. */
export function CreateAccountPage() {
  const search = useSearch({ strict: false }) as { gr?: string };
  const { status, profile } = useSession();
  const signIn = useSignInThenProfile();
  const captcha = useCaptcha();
  const programs = usePrograms();
  const gr = normalizeGr(search.gr ?? '');
  const [d, setD] = useState({ kind: 'student', fullName: '', email: '', phone: '', dateOfBirth: '', gender: '', programId: '' });
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [wait, setWait] = useState(60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;
  if (!isValidGr(gr)) return <Navigate to="/login" />;

  const set = (k: keyof typeof d, v: string) => { setError(null); setD((p) => ({ ...p, [k]: v })); };
  const email = normalizeEmail(d.email);
  const student = d.kind === 'student';
  const age = isValidDob(d.dateOfBirth) ? ageFromDob(d.dateOfBirth) : null;
  const payload = { ...d, gr, email, programId: student ? d.programId : '' };

  function detailsProblem(): { code: string; message: string } | null {
    if (!isValidName(d.fullName)) return { code: 'invalid', message: 'Enter your full name.' };
    if (!isValidEmail(email)) return { code: 'invalid_email', message: INVALID_EMAIL };
    if (!isValidPhone(d.phone)) return { code: 'invalid', message: 'Enter a valid phone number.' };
    if (!isValidDob(d.dateOfBirth)) return { code: 'invalid', message: 'Enter a valid date of birth.' };
    if (!d.gender) return { code: 'invalid', message: 'Select your gender.' };
    if (student && !d.programId) return { code: 'invalid', message: 'Select your program.' };
    return null;
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    const problem = detailsProblem();
    if (problem) return setError(problem);
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('new-start', payload, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r);
    setWait(r.wait ?? 60);
    setStep('code');
  }

  const emailError = error?.code === 'invalid_email' ? error.message : null;
  const failure = error && error.code !== 'invalid_email' && (
    <Alert kind="error">
      {error.message}
      {(error.code === 'listed' || error.code === 'claimed') && (
        <span className="block mt-1.5 font-normal"><Link to="/login" className={linkCls}>Go to log in</Link></span>
      )}
    </Alert>
  );

  return (
    <AuthShell title="Create your account" subtitle={`GR number ${gr} is not on the university list yet, so tell us a little about yourself.`}>
      {step === 'details' ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          {failure}
          <Field icon={Hash} label="GR number"><input value={gr} className={`${inputCls} font-mono`} disabled readOnly /></Field>
          <p className="-mt-3 text-[11px]"><Link to="/login" className={linkCls}>Use a different GR number</Link></p>
          <Field icon={GraduationCap} label="I am a">
            <select value={d.kind} onChange={(e) => set('kind', e.target.value)} className={inputCls}>
              <option value="student">Student</option><option value="faculty">Faculty</option>
            </select>
          </Field>
          <Field icon={User} label="Full name"><input value={d.fullName} onChange={(e) => set('fullName', e.target.value)} className={inputCls} autoComplete="name" required /></Field>
          <Field icon={Mail} label="Email" error={emailError} hint="We send a one-time code here to confirm it is yours.">
            <input type="email" value={d.email} onChange={(e) => set('email', e.target.value)} className={inputCls} autoComplete="email" required />
          </Field>
          <Field icon={Phone} label="Phone number"><input value={d.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} autoComplete="tel" inputMode="tel" required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field icon={Calendar} label="Date of birth" hint={age !== null ? `Age: ${age} years` : undefined}>
              <input type="date" value={d.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} className={inputCls} autoComplete="bday" required />
            </Field>
            <Field icon={User} label="Gender">
              <select value={d.gender} onChange={(e) => set('gender', e.target.value)} className={inputCls} required>
                <option value="">Select</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
              </select>
            </Field>
          </div>
          {student && (
            <Field icon={GraduationCap} label="Program">
              <select value={d.programId} onChange={(e) => set('programId', e.target.value)} className={inputCls} required disabled={programs.isLoading}>
                <option value="">{programs.isLoading ? 'Loading…' : 'Select your program'}</option>
                {programs.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          {programs.error && <Alert kind="error">Could not load the program list. Please refresh the page.</Alert>}
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Sending…' : 'Send code'}</button>
          <p className="text-xs text-neutral-500 text-center">
            Rather be added to the official list? <Link to="/request-verification" search={{ gr }} className={linkCls}>Ask the university</Link>
          </p>
        </form>
      ) : (
        <CodeForm
          notice={<>Check your email (<b>{email}</b>) for a 6-digit code. It works for 10 minutes.</>}
          about={{ gr, email }}
          initialWait={wait}
          finish={({ code, password, captcha: token }) => callAccount('new-finish', { ...payload, code, password }, token)}
          resend={(token) => callAccount('new-start', payload, token)}
          backLabel="Change details"
          onBack={() => setStep('details')}
          onDone={(password) => signIn(grLoginEmail(gr), password)}
        />
      )}
    </AuthShell>
  );
}
