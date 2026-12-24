import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatIST, isValidDob, isValidName, isValidPhone } from '@eventhive/shared';
import { Loader } from '../components/Loader';
import { Chip, ErrorNote, Field, Modal, PageHeader, ghostBtn, inputCls, primaryBtn, selectCls } from '../components/ui';
import { supabase } from '../supabase';
import { friendlyError, useHasPermission, usePrograms } from '../lib';

interface Account {
  user_id: string; account_type: 'student' | 'faculty' | 'guest'; registry_id: string | null; gr_number: string | null; full_name: string; email: string | null;
  program_name: string | null;
  phone: string | null; date_of_birth: string | null; gender: 'male' | 'female' | 'other' | null;
  is_active: boolean; blocked_at: string | null; created_at: string;
}
interface Correction { id: string; user_id: string; message: string; status: 'open' | 'resolved'; created_at: string }

const COLUMNS = 'user_id, account_type, registry_id, gr_number, program_name, full_name, email, phone, date_of_birth, gender, is_active, blocked_at, created_at';
const dangerBtn = 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-50';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A student or faculty account whose GR number is not on the university list: the person typed their own details. */
const isUnlisted = (a: Account) => a.account_type !== 'guest' && a.registry_id === null;

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function StatusChip({ a }: { a: Account }) {
  if (a.blocked_at) return <Chip tone="red">Blocked</Chip>;
  if (isUnlisted(a)) return <Chip tone="amber">Self-entered details</Chip>;
  if (!a.is_active) return <Chip tone="amber">Inactive in university list</Chip>;
  return <Chip tone="green">Active</Chip>;
}

function BlockDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const blocking = !account.blocked_at;
  const run = useMutation({
    mutationFn: async () => {
      const { error: err } = await supabase.rpc('set_account_blocked', { p_user_id: account.user_id, p_blocked: blocking });
      if (err) throw err;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['accounts'] }); onClose(); },
    onError: (e: Error) => setError(friendlyError(e)),
  });
  return (
    <Modal title={blocking ? 'Block this account?' : 'Unblock this account?'} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm">
          <b>{account.full_name}</b> {account.gr_number ? <span className="font-mono text-xs">({account.gr_number})</span> : `(${account.email})`}
        </p>
        <p className="text-sm text-neutral-600">
          {blocking
            ? 'They will be logged out on every device and cannot log in until you unblock them. Their registrations stay as they are.'
            : 'They will be able to log in again with their existing password.'}
        </p>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2">
          <button className={ghostBtn} onClick={onClose}>Cancel</button>
          <button className={blocking ? dangerBtn : primaryBtn} disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? 'Please wait…' : blocking ? 'Block account' : 'Unblock account'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RemoveDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: async () => {
      const { error: err } = await supabase.rpc('remove_unlisted_account', { p_user_id: account.user_id });
      if (err) throw err;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['accounts'] }); void qc.invalidateQueries({ queryKey: ['corrections'] }); onClose(); },
    onError: (e: Error) => setError(friendlyError(e)),
  });
  return (
    <Modal title="Remove this account?" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm"><b>{account.full_name}</b> <span className="font-mono text-xs">({account.gr_number})</span></p>
        <p className="text-sm text-neutral-600">
          This person typed their own details because their GR number is not on the university list. Remove the account if the details are wrong,
          for example someone used another person&apos;s GR number. The login is deleted for good. They can create an account again, or you can add
          the real person to the list in Students and they sign up with their code.
        </p>
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex justify-end gap-2">
          <button className={ghostBtn} onClick={onClose}>Cancel</button>
          <button className={dangerBtn} disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Please wait…' : 'Remove account'}</button>
        </div>
      </div>
    </Modal>
  );
}

function EditDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const qc = useQueryClient();
  const programs = usePrograms();
  const withProgram = account.account_type === 'student';
  const [d, setD] = useState({ full_name: account.full_name, phone: account.phone ?? '', date_of_birth: account.date_of_birth ?? '', gender: account.gender ?? '', program_name: account.program_name ?? '' });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const { data, error: err } = await supabase.from('profiles')
        .update({
          full_name: d.full_name.trim(), phone: d.phone.trim(), date_of_birth: d.date_of_birth, gender: d.gender as 'male' | 'female' | 'other',
          ...(withProgram ? { program_name: d.program_name } : {}),
        })
        .eq('user_id', account.user_id).select('user_id');
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed.');
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['accounts'] }); onClose(); },
    onError: (e: Error) => setError(friendlyError(e)),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValidName(d.full_name)) return setError('Enter the full name.');
    if (!isValidPhone(d.phone)) return setError('Enter a valid phone number.');
    if (!isValidDob(d.date_of_birth)) return setError('Enter a valid date of birth.');
    if (!d.gender) return setError('Select the gender.');
    if (withProgram && !d.program_name) return setError('Select the program.');
    setError(null);
    save.mutate();
  }
  return (
    <Modal title={account.account_type === 'guest' ? 'Edit guest details' : 'Edit details'} onClose={onClose}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Field label="Email" hint="This is the email the person gave and uses for codes, so it cannot be changed here."><input className={inputCls} value={account.email ?? ''} disabled /></Field>
        <Field label="Full name"><input className={inputCls} value={d.full_name} onChange={(e) => setD({ ...d, full_name: e.target.value })} required /></Field>
        <Field label="Phone number"><input className={inputCls} value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date of birth"><input type="date" className={inputCls} value={d.date_of_birth} onChange={(e) => setD({ ...d, date_of_birth: e.target.value })} required /></Field>
          <Field label="Gender">
            <select className={`${selectCls} w-full`} value={d.gender} onChange={(e) => setD({ ...d, gender: e.target.value as typeof d.gender })} required>
              <option value="">Select</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option>
            </select>
          </Field>
        </div>
        {withProgram && (
          <Field label="Program">
            <select className={`${selectCls} w-full`} value={d.program_name} onChange={(e) => setD({ ...d, program_name: e.target.value })} required>
              <option value="">Select</option>
              {(programs.data ?? []).filter((p) => p.is_active || p.name === d.program_name).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AccountsTab() {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [onlyBlocked, setOnlyBlocked] = useState(false);
  const [blocking, setBlocking] = useState<Account | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);
  const term = useDebounced(search).trim().replace(/[%,()*\\]/g, ' ').trim();

  const list = useQuery({
    queryKey: ['accounts', term, type, onlyBlocked],
    queryFn: async () => {
      let q = supabase.from('profiles').select(COLUMNS).order('created_at', { ascending: false }).limit(50);
      if (term) q = q.or(`full_name.ilike.%${term}%,gr_number.ilike.%${term}%,email.ilike.%${term}%`);
      if (type) q = q.eq('account_type', type as Account['account_type']);
      if (onlyBlocked) q = q.not('blocked_at', 'is', null);
      const { data, error } = await q;
      if (error) throw error;
      return data as Account[];
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input className={`${inputCls} max-w-xs`} placeholder="Search name, GR number or email" aria-label="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={selectCls} aria-label="Account type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All types</option><option value="student">Students</option><option value="faculty">Faculty</option><option value="guest">Guests</option>
        </select>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="w-4 h-4 accent-[#b8860b]" checked={onlyBlocked} onChange={(e) => setOnlyBlocked(e.target.checked)} /> Only blocked
        </label>
      </div>
      {list.isLoading && <Loader text="Loading accounts…" />}
      {list.error && <ErrorNote>Could not load accounts: {friendlyError(list.error as Error)}</ErrorNote>}
      <ul className="grid gap-3">
        {list.data?.map((a) => (
          <li key={a.user_id} className="bg-white border border-line rounded-2xl p-4 shadow-sm flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold flex flex-wrap items-center gap-2">
                {a.full_name}
                <Chip tone="grey">{cap(a.account_type)}</Chip>
                <StatusChip a={a} />
              </div>
              <div className="text-sm text-neutral-600 break-all">
                {a.gr_number && <span className="font-mono text-xs mr-2">{a.gr_number}</span>}{a.email}{a.phone ? ` · ${a.phone}` : ''}
              </div>
              {a.program_name && <div className="text-xs text-neutral-500">{a.program_name}</div>}
              <div className="text-xs text-neutral-400 mt-0.5">Joined {formatIST(a.created_at)}</div>
            </div>
            <div className="flex gap-2">
              {(a.account_type === 'guest' || isUnlisted(a)) && <button className={ghostBtn} onClick={() => setEditing(a)}>Edit</button>}
              {isUnlisted(a) && <button className={ghostBtn} onClick={() => setRemoving(a)}>Remove</button>}
              <button className={ghostBtn} onClick={() => setBlocking(a)}>{a.blocked_at ? 'Unblock' : 'Block'}</button>
            </div>
          </li>
        ))}
        {list.data?.length === 0 && <li className="text-sm text-neutral-500 py-8 text-center">No accounts found.</li>}
      </ul>
      {list.data?.length === 50 && <p className="text-xs text-neutral-500">Showing the newest 50. Search to find someone specific.</p>}
      {blocking && <BlockDialog account={blocking} onClose={() => setBlocking(null)} />}
      {editing && <EditDialog account={editing} onClose={() => setEditing(null)} />}
      {removing && <RemoveDialog account={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function CorrectionsTab() {
  const qc = useQueryClient();
  const [showDone, setShowDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);

  const list = useQuery({
    queryKey: ['corrections', showDone],
    queryFn: async () => {
      let q = supabase.from('profile_correction_requests').select('id, user_id, message, status, created_at').order('created_at', { ascending: false }).limit(100);
      if (!showDone) q = q.eq('status', 'open');
      const { data, error: err } = await q;
      if (err) throw err;
      const requests = data as Correction[];
      const ids = [...new Set(requests.map((r) => r.user_id))];
      const people = ids.length ? await supabase.from('profiles').select(COLUMNS).in('user_id', ids) : { data: [], error: null };
      if (people.error) throw people.error;
      const byId = new Map((people.data as Account[]).map((p) => [p.user_id, p]));
      return requests.map((r) => ({ ...r, person: byId.get(r.user_id) ?? null }));
    },
  });
  const resolve = useMutation({
    mutationFn: async (id: string) => {
      const { data, error: err } = await supabase.from('profile_correction_requests').update({ status: 'resolved' }).eq('id', id).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed.');
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ['corrections'] }); },
    onError: (e: Error) => setError(friendlyError(e)),
  });

  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="w-4 h-4 accent-[#b8860b]" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show resolved requests
      </label>
      {error && <ErrorNote>{error}</ErrorNote>}
      {list.isLoading && <Loader text="Loading requests…" />}
      {list.error && <ErrorNote>Could not load requests: {friendlyError(list.error as Error)}</ErrorNote>}
      <ul className="grid gap-3">
        {list.data?.map((r) => (
          <li key={r.id} className="bg-white border border-line rounded-2xl p-4 shadow-sm flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold">
                {r.person?.full_name ?? 'Unknown person'}
                {r.person?.gr_number && <span className="font-mono text-xs text-neutral-500 ml-2">{r.person.gr_number}</span>}
              </div>
              <p className="mt-1.5 text-sm text-neutral-700">“{r.message}”</p>
              <div className="mt-1 text-xs text-neutral-400">
                {formatIST(r.created_at)}
                {r.person && r.person.registry_id !== null && ' · University record: fix it in Students, then mark resolved.'}
              </div>
            </div>
            {r.status === 'open' ? (
              <div className="flex gap-2">
                {r.person && (r.person.account_type === 'guest' || isUnlisted(r.person)) && <button className={ghostBtn} onClick={() => setEditing(r.person)}>Edit details</button>}
                <button className={primaryBtn} disabled={resolve.isPending} onClick={() => resolve.mutate(r.id)}>Mark resolved</button>
              </div>
            ) : (
              <Chip tone="green">Resolved</Chip>
            )}
          </li>
        ))}
        {list.data?.length === 0 && <li className="text-sm text-neutral-500 py-8 text-center">No correction requests.</li>}
      </ul>
      {editing && <EditDialog account={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function UsersPage() {
  const allowed = useHasPermission('users.manage');
  const [tab, setTab] = useState<'accounts' | 'corrections'>('accounts');
  if (!allowed) return <ErrorNote>You do not have permission to manage user accounts.</ErrorNote>;
  const tabCls = (t: string) => `px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === t ? 'border-gold-700 text-gold-700' : 'border-transparent text-neutral-500 hover:text-ink'}`;
  return (
    <div className="space-y-5">
      <PageHeader title="Users" subtitle="People who have created an account. Block someone, fix details of guests and of people who entered their own details, or answer correction requests." />
      <div className="flex border-b border-line" role="tablist">
        <button role="tab" aria-selected={tab === 'accounts'} className={tabCls('accounts')} onClick={() => setTab('accounts')}>Accounts</button>
        <button role="tab" aria-selected={tab === 'corrections'} className={tabCls('corrections')} onClick={() => setTab('corrections')}>Correction requests</button>
      </div>
      {tab === 'accounts' ? <AccountsTab /> : <CorrectionsTab />}
    </div>
  );
}
