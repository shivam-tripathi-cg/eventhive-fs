import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseSettingInput, settingToText, type Json } from '@eventhive/shared';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';

interface Row { key: string; value: Json; is_public: boolean; description: string | null }

function SettingRow({ row }: { row: Row }) {
  const qc = useQueryClient();
  const [text, setText] = useState(settingToText(row.value));
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const dirty = text !== settingToText(row.value);

  const save = useMutation({
    mutationFn: async () => {
      const parsed = parseSettingInput(row.value, text);
      if (!parsed.ok) throw new Error(parsed.error);
      const { data, error } = await supabase.from('site_settings').update({ value: parsed.value }).eq('key', row.key).select('key');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('Not allowed. You need the content permission and 2-step login.');
    },
    onSuccess: () => {
      setMessage({ kind: 'ok', text: 'Saved.' });
      void qc.invalidateQueries({ queryKey: ['site_settings'] });
    },
    onError: (e: Error) => setMessage({ kind: 'error', text: e.message }),
  });

  return (
    <div className="bg-white border border-line rounded-2xl p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-sm">{row.description ?? row.key}</div>
          <div className="text-xs text-neutral-400 font-mono">{row.key}</div>
        </div>
        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${row.is_public ? 'bg-emerald-50 text-emerald-700' : 'bg-neutral-100 text-neutral-600'}`}>
          {row.is_public ? 'Public' : 'Private'}
        </span>
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); setMessage(null); }}
          className="flex-1 min-w-0 rounded-xl border border-line px-3.5 py-2 text-sm outline-none focus:border-gold-700"
          aria-label={row.key}
        />
        <button
          onClick={() => save.mutate()}
          disabled={!dirty || save.isPending}
          className="px-4 py-2 rounded-xl bg-gold-gradient text-white text-sm font-bold disabled:opacity-40"
        >
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
      {message && (
        <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-2 text-xs ${message.kind === 'error' ? 'text-rose-700' : 'text-emerald-700'}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SettingsPage() {
  const q = useQuery({
    queryKey: ['site_settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('site_settings').select('key, value, is_public, description').order('key');
      if (error) throw error;
      return data as Row[];
    },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-3xl font-bold">Site settings</h1>
        <p className="text-sm text-neutral-500 mt-1">Anything changed here updates the public website.</p>
      </div>
      {q.isLoading && <Loader text="Loading settings…" />}
      {q.error && <p role="alert" className="text-sm text-rose-700">Could not load settings: {(q.error as Error).message}</p>}
      <div className="grid gap-3">
        {q.data?.filter((row) => row.key !== 'featured_event_id').map((row) => <SettingRow key={`${row.key}:${settingToText(row.value)}`} row={row} />)}
      </div>
    </div>
  );
}
