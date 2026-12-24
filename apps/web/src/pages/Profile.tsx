import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatIST, passwordProblem } from '@eventhive/shared';
import { supabase } from '../supabase';
import { useSession, type Profile } from '../session';
import { Alert, darkBtn, plainInputCls, primaryBtn } from '../components/ui';
import { PasswordField } from '../components/ui';
import { Loader } from '../components/Loader';

const dateOnly = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-line rounded-3xl shadow-sm p-6">
      <h2 className="font-serif text-xl font-bold">{title}</h2>
      {note && <p className="text-xs text-neutral-500 mt-1">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Details({ p }: { p: Profile }) {
  const rows: [string, string | null][] = [
    ['Full name', p.full_name],
    ['Account type', cap(p.account_type)],
    ['GR number', p.gr_number],
    ['Program', p.program_name],
    ['Email', p.email],
    ['Phone', p.phone],
    ['Date of birth', p.date_of_birth ? dateOnly(p.date_of_birth) : null],
    ['Gender', p.gender ? cap(p.gender) : null],
  ];
  return (
    <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-4">
      {rows.filter(([, v]) => v).map(([k, v]) => (
        <div key={k}>
          <dt className="text-[11px] font-semibold text-neutral-500">{k}</dt>
          <dd className={`text-sm font-semibold ${k === 'GR number' ? 'font-mono' : ''} break-words`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ChangePassword({ authEmail, grOrEmail }: { authEmail: string; grOrEmail: { gr?: string; email?: string } }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(next, grOrEmail);
    if (problem) return setMsg({ kind: 'error', text: problem });
    if (next !== confirm) return setMsg({ kind: 'error', text: 'The two new passwords do not match.' });
    if (next === current) return setMsg({ kind: 'error', text: 'The new password must be different from the current one.' });
    setBusy(true);
    setMsg(null);
    // Check the current password first, so a borrowed phone cannot change it.
    const check = await supabase.auth.signInWithPassword({ email: authEmail, password: current });
    if (check.error) {
      setBusy(false);
      return setMsg({ kind: 'error', text: check.error.code === 'invalid_credentials' ? 'Your current password is not correct.' : 'Could not check your password. Try again in a minute.' });
    }
    const { error } = await supabase.auth.updateUser({ password: next });
    setBusy(false);
    if (error) return setMsg({ kind: 'error', text: error.code === 'weak_password' ? 'Choose a stronger password.' : 'Could not change the password. Please try again.' });
    setCurrent(''); setNext(''); setConfirm('');
    setMsg({ kind: 'ok', text: 'Password changed. Your other devices have been logged out.' });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 max-w-sm" noValidate>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
      <PasswordField label="New password" value={next} onChange={setNext} autoComplete="new-password" hint="At least 10 characters." />
      <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      <button type="submit" disabled={busy} className={darkBtn}>{busy ? 'Saving…' : 'Change password'}</button>
    </form>
  );
}

function Corrections({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['my_corrections', userId],
    queryFn: async () => {
      const { data, error: err } = await supabase.from('profile_correction_requests').select('id, message, status, created_at').order('created_at', { ascending: false }).limit(10);
      if (err) throw err;
      return data;
    },
  });
  const send = useMutation({
    mutationFn: async () => {
      const { error: err } = await supabase.from('profile_correction_requests').insert({ message: message.trim() });
      if (err) throw err;
    },
    onSuccess: () => { setMessage(''); setError(null); void qc.invalidateQueries({ queryKey: ['my_corrections'] }); },
    onError: (e: Error) => setError(e.message.includes('open requests') ? e.message : 'Could not send your request. Please try again.'),
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (message.trim().length < 5) return setError('Please describe what is wrong (at least 5 characters).');
    send.mutate();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="space-y-3 max-w-xl" noValidate>
        {error && <Alert kind="error">{error}</Alert>}
        <textarea
          value={message} onChange={(e) => { setError(null); setMessage(e.target.value); }} maxLength={500}
          className={`${plainInputCls} min-h-[90px]`} placeholder="For example: my date of birth is wrong, it should be 4 March 2005." aria-label="What should be corrected?"
        />
        <button type="submit" disabled={send.isPending} className={`${primaryBtn} sm:w-auto sm:px-6`}>{send.isPending ? 'Sending…' : 'Send request'}</button>
      </form>
      {list.data && list.data.length > 0 && (
        <ul className="divide-y divide-line border border-line rounded-2xl">
          {list.data.map((r) => (
            <li key={r.id} className="p-3 flex items-start justify-between gap-3">
              <div>
                <p className="text-sm">{r.message}</p>
                <p className="text-[11px] text-neutral-400 mt-0.5">{formatIST(r.created_at)}</p>
              </div>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${r.status === 'open' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
                {r.status === 'open' ? 'Waiting' : 'Done'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ProfilePage() {
  const { status, profile, profileLoading, authEmail, userId } = useSession();
  if (status === 'loading' || profileLoading) return <Loader text="Loading your profile…" />;
  if (status === 'out' || !profile || !userId || !authEmail) return <Navigate to="/login" />;
  const guest = profile.account_type === 'guest';
  const unlisted = !guest && profile.registry_id === null;

  return (
    <div className="max-w-3xl w-full mx-auto px-4 py-8 space-y-6">
      <header>
        <h1 className="font-serif text-3xl font-bold">Your profile</h1>
        <p className="text-sm text-neutral-500 mt-1">{guest ? 'Guest account' : 'Details come from the university records.'}</p>
      </header>
      {unlisted && <Alert kind="info">Your GR number is not on the university list yet, so these details are the ones you entered. An admin can check them. If something is wrong, send a correction request below.</Alert>}
      <Card title="Your details" note="These cannot be edited here. If something is wrong, send a correction request below.">
        <Details p={profile} />
      </Card>
      <Card title="Change password">
        <ChangePassword authEmail={authEmail} grOrEmail={profile.gr_number ? { gr: profile.gr_number } : { email: profile.email ?? undefined }} />
      </Card>
      <Card title="Ask for a correction" note={guest || unlisted ? 'An admin will update your details.' : 'The university records team will check and fix it.'}>
        <Corrections userId={userId} />
      </Card>
    </div>
  );
}
