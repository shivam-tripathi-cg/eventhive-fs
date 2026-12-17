import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from '@tanstack/react-router';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth';
import { supabase } from '../supabase';
import { Brand } from '../components/Brand';
import { Loader } from '../components/Loader';

/** supabase-js returns the QR as an SVG data link with unescaped markup; encode it so every browser renders it. */
function qrImageSrc(qr: string): string {
  const m = qr.match(/^data:image\/svg\+xml;utf-?8,([\s\S]*)$/);
  return m ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(m[1])}` : qr;
}

function CodeForm({ onSubmit, busy, label }: { onSubmit: (code: string) => void; busy: boolean; label: string }) {
  const [code, setCode] = useState('');
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(code.replace(/\s/g, ''));
  }
  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <label className="block text-sm font-semibold">
        6-digit code
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          className="mt-1 w-full rounded-xl border border-line px-3.5 py-2.5 text-lg tracking-[0.4em] text-center outline-none focus:border-gold-700"
        />
      </label>
      <button
        type="submit"
        disabled={busy || code.length !== 6}
        className="w-full bg-gold-gradient text-white font-bold text-sm rounded-xl py-3 shadow-gold-glow disabled:opacity-60"
      >
        {busy ? 'Checking…' : label}
      </button>
    </form>
  );
}

/** Set up an authenticator app (first time, or an extra device from the Security page). */
export function EnrollPanel({ onDone }: { onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) {
        if (f.factor_type === 'totp' && f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error: err } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Device ${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 6)}`,
      });
      if (cancelled) return;
      if (err || !data) setError(err?.message ?? 'Could not start setup.');
      else setFactor({ id: data.id, qr: qrImageSrc(data.totp.qr_code), secret: data.totp.secret });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function verify(code: string) {
    if (!factor) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (err) setError('That code is not correct. Try the newest code.');
    else onDone();
  }

  if (error && !factor) return <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p>;
  if (!factor) return <Loader text="Preparing setup…" />;

  return (
    <div className="mt-4">
      <ol className="text-sm text-neutral-700 space-y-1 list-decimal pl-5">
        <li>Open an authenticator app (Google Authenticator, Microsoft Authenticator, Authy).</li>
        <li>Scan this QR code, or type the key below.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <img src={factor.qr} alt="QR code for your authenticator app" className="mx-auto my-4 w-44 h-44" />
      <p className="text-xs text-center text-neutral-500 break-all">
        Key: <span className="font-mono text-neutral-800 select-all">{factor.secret}</span>
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <CodeForm onSubmit={(c) => void verify(c)} busy={busy} label="Turn on 2-step login" />
    </div>
  );
}

function VerifyPanel() {
  const { refresh } = useAuth();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.auth.mfa.listFactors();
      setFactorId(data?.totp[0]?.id ?? null);
    })();
  }, []);

  async function verify(code: string) {
    if (!factorId) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (err) {
      setError('That code is not correct. Try the newest code.');
      setBusy(false);
      return;
    }
    await refresh();
    setBusy(false);
  }

  if (!factorId) return <Loader text="Loading…" />;
  return (
    <div className="mt-4">
      <p className="text-sm text-neutral-600">Enter the code from your authenticator app.</p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      <CodeForm onSubmit={(c) => void verify(c)} busy={busy} label="Verify" />
    </div>
  );
}

export function MfaPage() {
  const { state, refresh, signOut } = useAuth();
  const done = useCallback(() => void refresh(), [refresh]);

  if (state.status === 'loading') return <Loader text="Checking your session…" />;
  if (state.status === 'signed_out' || state.status === 'not_staff') return <Navigate to="/login" />;
  if (state.status === 'ready') return <Navigate to="/" />;

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-line rounded-3xl shadow-xl p-7">
        <Brand />
        <h1 className="font-serif text-2xl font-bold mt-6 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-gold-700" />
          {state.status === 'needs_mfa_enroll' ? 'Set up 2-step login' : '2-step verification'}
        </h1>
        {state.status === 'needs_mfa_enroll' ? <EnrollPanel onDone={done} /> : <VerifyPanel />}
        <button onClick={() => void signOut()} className="mt-5 w-full text-xs font-semibold text-neutral-500 hover:text-neutral-800">
          Use a different account
        </button>
      </div>
    </div>
  );
}
