import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Smartphone, Trash2 } from 'lucide-react';
import { formatIST } from '@eventhive/shared';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';
import { EnrollPanel } from './Mfa';

export function SecurityPage() {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const factors = useQuery({
    queryKey: ['mfa_factors'],
    queryFn: async () => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return data.totp;
    },
  });
  const remove = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mfa_factors'] }),
  });

  const list = factors.data ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-bold">Security</h1>
        <p className="text-sm text-neutral-500 mt-1">Keep at least two devices set up so you can never be locked out.</p>
      </div>

      {factors.isLoading && <Loader text="Loading devices…" />}
      <ul className="grid gap-3">
        {list.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-3 bg-white border border-line rounded-2xl p-4 shadow-sm">
            <div className="flex items-center gap-3 min-w-0">
              <Smartphone className="w-5 h-5 text-gold-700 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold text-sm truncate">{f.friendly_name ?? 'Authenticator'}</div>
                <div className="text-xs text-neutral-500">Added {formatIST(f.created_at, { hour: undefined, minute: undefined })}</div>
              </div>
            </div>
            <button
              onClick={() => remove.mutate(f.id)}
              disabled={list.length < 2 || remove.isPending}
              title={list.length < 2 ? 'Add another device before removing this one' : 'Remove device'}
              className="p-2 rounded-lg text-neutral-500 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30"
              aria-label="Remove device"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </li>
        ))}
      </ul>
      {remove.error && <p role="alert" className="text-sm text-rose-700">{(remove.error as Error).message}</p>}

      {adding ? (
        <div className="bg-white border border-line rounded-2xl p-5 shadow-sm max-w-sm">
          <h2 className="font-serif text-lg font-bold">Add another device</h2>
          <EnrollPanel onDone={() => { setAdding(false); void qc.invalidateQueries({ queryKey: ['mfa_factors'] }); }} />
          <button onClick={() => setAdding(false)} className="mt-3 text-xs font-semibold text-neutral-500">Cancel</button>
        </div>
      ) : (
        <button onClick={() => setAdding(true)} className="px-4 py-2.5 rounded-xl bg-gold-gradient text-white text-sm font-bold shadow-gold-glow">
          Add a device
        </button>
      )}
    </div>
  );
}
