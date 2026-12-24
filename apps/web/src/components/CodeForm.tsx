import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { KeyRound } from 'lucide-react';
import { isValidCode, passwordProblem } from '@eventhive/shared';
import type { AccountReply } from '../account';
import { useCaptcha } from './Turnstile';
import { Alert, Field, PasswordField, inputCls, linkCls, primaryBtn, useCooldown } from './ui';

interface Props {
  notice: ReactNode;
  /** What the password must not contain (GR number, email name). */
  about: { gr?: string; email?: string };
  initialWait: number;
  finish: (v: { code: string; password: string; captcha: string }) => Promise<AccountReply>;
  resend: (captcha: string) => Promise<AccountReply>;
  backLabel: string;
  onBack: () => void;
  /** Called after the account was created, with the password the person chose. */
  onDone: (password: string) => Promise<void>;
}

/** Second step of every sign-up: the code from the email, a password, and "send again". */
export function CodeForm({ notice, about, initialWait, finish, resend, backLabel, onBack, onDone }: Props) {
  const captcha = useCaptcha();
  const [cooldown, setCooldown] = useCooldown();
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setCooldown(initialWait); }, [initialWait, setCooldown]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password, about);
    if (!isValidCode(code)) return setError('Enter the 6-digit code from your email.');
    if (problem) return setError(problem);
    if (password !== confirm) return setError('The two passwords do not match.');
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await finish({ code, password, captcha: captcha.token });
    captcha.renew();
    if (!r.ok) {
      setBusy(false);
      return setError(r.message);
    }
    await onDone(password);
    setBusy(false);
  }

  async function onResend() {
    if (!captcha.token) return;
    setBusy(true);
    setError(null);
    const r = await resend(captcha.token);
    captcha.renew();
    setBusy(false);
    if (!r.ok) return setError(r.message);
    setCooldown(r.wait ?? 60);
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Alert kind="ok">{notice}</Alert>
      {error && <Alert kind="error">{error}</Alert>}
      <Field icon={KeyRound} label="Code from the email">
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${inputCls} font-mono tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      </Field>
      <PasswordField label="Choose a password" value={password} onChange={setPassword} autoComplete="new-password" hint="At least 10 characters. A few unrelated words work well." />
      <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      {captcha.widget}
      <button type="submit" disabled={busy || !captcha.token} className={primaryBtn}>{busy ? 'Please wait…' : 'Create account'}</button>
      <div className="flex justify-between text-xs">
        <button type="button" className={linkCls} onClick={onBack}>{backLabel}</button>
        <button type="button" className={`${linkCls} disabled:opacity-50 disabled:no-underline`} disabled={cooldown > 0 || busy || !captcha.token} onClick={() => void onResend()}>
          {cooldown > 0 ? `Send again in ${cooldown}s` : 'Send code again'}
        </button>
      </div>
    </form>
  );
}
