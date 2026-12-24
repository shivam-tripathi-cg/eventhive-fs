import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowRight, Hash } from 'lucide-react';
import { isValidEmail, isValidGr, normalizeEmail, normalizeGr } from '@eventhive/shared';
import { callAccount } from '../account';
import { INVALID_EMAIL } from '../messages';
import { useCaptcha } from './Turnstile';
import { Alert, Field, inputCls, primaryBtn } from './ui';

export type GrOutcome =
  | { kind: 'account'; gr: string } // has an account: ask for the password
  | { kind: 'email'; email: string } // a guest typed their email: ask for the password
  | { kind: 'code'; gr: string; masked: string; wait: number } // on the university list, no account yet: a code was emailed
  | { kind: 'unknown'; gr: string }; // not on the list: create an account with own details

/**
 * First screen of log in and sign up. The server looks the GR number up and says which way to go,
 * so nobody has to know whether they already have an account.
 */
export function GrStep({ allowEmail, onOutcome, label = 'Continue' }: { allowEmail: boolean; onOutcome: (o: GrOutcome) => void; label?: string }) {
  const captcha = useCaptcha();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isGr = isValidGr(value);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (isGr) {
      if (!captcha.token) return;
      setBusy(true);
      setError(null);
      const gr = normalizeGr(value);
      const r = await callAccount('gr-check', { gr }, captcha.token);
      captcha.renew();
      setBusy(false);
      if (!r.ok) return setError(r.message);
      if (r.status === 'account') return onOutcome({ kind: 'account', gr });
      if (r.status === 'signup') return onOutcome({ kind: 'code', gr, masked: r.email ?? '', wait: r.wait ?? 60 });
      return onOutcome({ kind: 'unknown', gr });
    }
    const email = normalizeEmail(value);
    if (allowEmail && isValidEmail(email)) return onOutcome({ kind: 'email', email });
    if (allowEmail && value.includes('@')) return setError(INVALID_EMAIL);
    setError(allowEmail ? 'Enter your 6-digit GR number. Guests can use their email.' : 'GR number must be exactly 6 digits.');
  }

  const wantsCheck = isGr || !allowEmail;
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {error && <Alert kind="error">{error}</Alert>}
      <Field
        icon={Hash}
        label={allowEmail ? 'GR number or email' : 'GR number'}
        hint={allowEmail ? 'Students and faculty: your 6-digit GR number. Guests: your email.' : 'We check the university list and email a one-time code if you are on it.'}
      >
        <input
          value={value} onChange={(e) => { setError(null); setValue(e.target.value); }}
          className={`${inputCls} ${isGr ? 'font-mono' : ''}`} autoComplete="username" inputMode={allowEmail ? 'text' : 'numeric'} maxLength={allowEmail ? 200 : 10} required
        />
      </Field>
      {captcha.widget}
      <button type="submit" disabled={busy || (wantsCheck && !captcha.token)} className={primaryBtn}>
        {busy ? 'Checking…' : label} <ArrowRight className="w-4 h-4" />
      </button>
    </form>
  );
}
