import { useState } from 'react';
import { Link, Navigate, useNavigate } from '@tanstack/react-router';
import { grLoginEmail } from '@eventhive/shared';
import { callAccount } from '../account';
import { useSession } from '../session';
import { useSignInThenProfile } from '../hooks';
import { CodeForm } from '../components/CodeForm';
import { GrStep, type GrOutcome } from '../components/GrStep';
import { Alert, AuthShell, linkCls } from '../components/ui';

export const signupTabs = (active: 'registry' | 'guest') => [
  { to: '/signup', label: 'Student or faculty', active: active === 'registry' },
  { to: '/guest-signup', label: 'Guest', active: active === 'guest' },
];

export function SignupPage() {
  const navigate = useNavigate();
  const { status, profile } = useSession();
  const signIn = useSignInThenProfile();
  const [code, setCode] = useState<{ gr: string; masked: string; wait: number } | null>(null);
  const [existing, setExisting] = useState<string | null>(null);

  if (status === 'in' && profile) return <Navigate to="/profile" />;

  function onOutcome(o: GrOutcome) {
    if (o.kind === 'code') setCode({ gr: o.gr, masked: o.masked, wait: o.wait });
    else if (o.kind === 'account') setExisting(o.gr);
    else if (o.kind === 'unknown') void navigate({ to: '/create-account', search: { gr: o.gr } });
  }

  return (
    <AuthShell title="Create your account" subtitle="Students and faculty sign up with their GR number." tabs={signupTabs('registry')}>
      {code ? (
        <CodeForm
          notice={<>We sent a 6-digit code to <b>{code.masked}</b>. It works for 10 minutes.</>}
          about={{ gr: code.gr }}
          initialWait={code.wait}
          finish={({ code: c, password, captcha }) => callAccount('signup-finish', { gr: code.gr, code: c, password }, captcha)}
          resend={(captcha) => callAccount('signup-start', { gr: code.gr }, captcha)}
          backLabel="Change GR number"
          onBack={() => setCode(null)}
          onDone={(password) => signIn(grLoginEmail(code.gr), password)}
        />
      ) : (
        <>
          {existing && (
            <Alert kind="info">
              GR number {existing} already has an account. <Link to="/login" className={linkCls}>Log in</Link> or <Link to="/forgot-password" className={linkCls}>reset your password</Link>.
            </Alert>
          )}
          <GrStep allowEmail={false} onOutcome={onOutcome} />
        </>
      )}
      <p className="text-xs text-neutral-500 text-center">Already have an account? <Link to="/login" className={linkCls}>Log in</Link></p>
    </AuthShell>
  );
}
