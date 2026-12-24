import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { Hash, Mail, MessageSquare, Phone, User } from 'lucide-react';
import { isValidEmail, isValidGr, isValidName, isValidPhone, normalizeEmail, normalizeGr } from '@eventhive/shared';
import { callAccount } from '../account';
import { INVALID_EMAIL } from '../messages';
import { useCaptcha } from '../components/Turnstile';
import { Alert, AuthShell, Field, inputCls, linkCls, primaryBtn } from '../components/ui';

export function RequestVerificationPage() {
  const search = useSearch({ strict: false }) as { gr?: string };
  const captcha = useCaptcha();
  const [d, setD] = useState({ gr: search.gr ?? '', fullName: '', email: '', phone: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof d, v: string) => { setError(null); setD((p) => ({ ...p, [k]: v })); };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValidGr(d.gr)) return setError('GR number must be exactly 6 digits.');
    if (!isValidName(d.fullName)) return setError('Enter your full name.');
    if (!isValidEmail(normalizeEmail(d.email))) return setError(INVALID_EMAIL);
    if (d.phone.trim() && !isValidPhone(d.phone)) return setError('Enter a valid phone number.');
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await callAccount('request-verification', { ...d, gr: normalizeGr(d.gr), email: normalizeEmail(d.email) }, captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setSent(true);
  }

  return (
    <AuthShell title="Ask to be added" subtitle="If your GR number is not in the university list, send your details. An admin will check them.">
      {sent ? (
        <>
          <Alert kind="ok">Your request has been sent. Once you are added to the list, come back and create your account.</Alert>
          <Link to="/signup" className={primaryBtn}>Back to sign up</Link>
        </>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert kind="error">{error}</Alert>}
          <Field icon={Hash} label="GR number"><input value={d.gr} onChange={(e) => set('gr', e.target.value)} className={`${inputCls} font-mono`} inputMode="numeric" maxLength={10} required /></Field>
          <Field icon={User} label="Full name"><input value={d.fullName} onChange={(e) => set('fullName', e.target.value)} className={inputCls} autoComplete="name" required /></Field>
          <Field icon={Mail} label="Email" hint="Use the email you want codes sent to."><input type="email" value={d.email} onChange={(e) => set('email', e.target.value)} className={inputCls} autoComplete="email" required /></Field>
          <Field icon={Phone} label="Phone number (optional)"><input value={d.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls} autoComplete="tel" inputMode="tel" /></Field>
          <Field icon={MessageSquare} label="Message (optional)" hint="For example your program and year.">
            <textarea value={d.message} onChange={(e) => set('message', e.target.value)} className={`${inputCls} min-h-[80px]`} maxLength={500} />
          </Field>
          {captcha.widget}
          <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Sending…' : 'Send request'}</button>
          <p className="text-xs text-neutral-500 text-center"><Link to="/signup" className={linkCls}>Back to sign up</Link></p>
        </form>
      )}
    </AuthShell>
  );
}
