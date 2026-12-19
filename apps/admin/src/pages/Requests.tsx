import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatIST } from '@eventhive/shared';
import { Loader } from '../components/Loader';
import { PersonForm } from '../components/PersonForm';
import { Chip, ErrorNote, PageHeader, ghostBtn, primaryBtn } from '../components/ui';
import { supabase } from '../supabase';
import { friendlyError, useHasPermission } from '../lib';

interface Req {
  id: string; gr_number: string; full_name: string; email: string; phone: string | null;
  message: string | null; status: 'open' | 'approved' | 'rejected'; created_at: string;
}

export function RequestsPage() {
  const allowed = useHasPermission('students.manage');
  const qc = useQueryClient();
  const [showHandled, setShowHandled] = useState(false);
  const [adding, setAdding] = useState<Req | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    enabled: allowed,
    queryKey: ['verification_requests', showHandled],
    queryFn: async () => {
      let q = supabase.from('verification_requests').select('id, gr_number, full_name, email, phone, message, status, created_at').order('created_at', { ascending: false }).limit(100);
      if (!showHandled) q = q.eq('status', 'open');
      const { data, error: err } = await q;
      if (err) throw err;
      return data as Req[];
    },
  });
  const setStatus = useMutation({
    mutationFn: async (v: { id: string; status: 'approved' | 'rejected' }) => {
      const { data, error: err } = await supabase.from('verification_requests').update({ status: v.status }).eq('id', v.id).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed.');
    },
    onSuccess: () => { setError(null); void qc.invalidateQueries({ queryKey: ['verification_requests'] }); },
    onError: (e: Error) => setError(friendlyError(e)),
  });

  if (!allowed) return <ErrorNote>You do not have permission to handle verification requests.</ErrorNote>;

  return (
    <div className="space-y-5">
      <PageHeader title="Verification requests" subtitle="People whose GR number was not found when they tried to sign up." />
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className="w-4 h-4 accent-[#b8860b]" checked={showHandled} onChange={(e) => setShowHandled(e.target.checked)} /> Show handled requests
      </label>
      {error && <ErrorNote>{error}</ErrorNote>}
      {list.isLoading && <Loader text="Loading requests…" />}
      {list.error && <ErrorNote>Could not load requests: {friendlyError(list.error as Error)}</ErrorNote>}
      <ul className="grid gap-3">
        {list.data?.map((r) => (
          <li key={r.id} className="bg-white border border-line rounded-2xl p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold">{r.full_name} <span className="font-mono text-xs text-neutral-500 ml-1">{r.gr_number}</span></div>
                <div className="text-sm text-neutral-600">{r.email}{r.phone ? ` · ${r.phone}` : ''}</div>
                {r.message && <p className="mt-2 text-sm text-neutral-700">“{r.message}”</p>}
                <div className="mt-1 text-xs text-neutral-400">{formatIST(r.created_at)}</div>
              </div>
              {r.status === 'open' ? (
                <div className="flex gap-2">
                  <button className={primaryBtn} onClick={() => setAdding(r)}>Add to list</button>
                  <button className={ghostBtn} onClick={() => setStatus.mutate({ id: r.id, status: 'rejected' })}>Reject</button>
                </div>
              ) : (
                <Chip tone={r.status === 'approved' ? 'green' : 'grey'}>{r.status === 'approved' ? 'Approved' : 'Rejected'}</Chip>
              )}
            </div>
          </li>
        ))}
        {list.data?.length === 0 && <li className="text-sm text-neutral-500 py-8 text-center">No requests.</li>}
      </ul>

      {adding && (
        <PersonForm
          initial={{ gr_number: adding.gr_number, full_name: adding.full_name, email: adding.email, phone: adding.phone ?? '' }}
          onClose={() => setAdding(null)}
          onSaved={() => { setStatus.mutate({ id: adding.id, status: 'approved' }); setAdding(null); void qc.invalidateQueries({ queryKey: ['registry'] }); }}
        />
      )}
    </div>
  );
}
