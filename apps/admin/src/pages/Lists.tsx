import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Plus } from 'lucide-react';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';
import { Chip, ErrorNote, PageHeader, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { friendlyError, useDepartments, useHasPermission, usePrograms, type ListRow } from '../lib';

function ListCard({ table, title, rows, loading }: { table: 'programs' | 'departments'; title: string; rows: ListRow[] | undefined; loading: boolean }) {
  const qc = useQueryClient();
  const [newName, setNewName] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['list', table] });

  const add = useMutation({
    mutationFn: async (name: string) => {
      const sort = (rows?.reduce((m, r) => Math.max(m, r.sort), 0) ?? 0) + 10;
      const { error: err } = await supabase.from(table).insert({ name, sort });
      if (err) throw err;
    },
    onSuccess: () => { setNewName(''); setError(null); refresh(); },
    onError: (e: Error) => setError(friendlyError(e)),
  });
  const update = useMutation({
    mutationFn: async (v: { id: string; patch: { name?: string; is_active?: boolean } }) => {
      const { data, error: err } = await supabase.from(table).update(v.patch).eq('id', v.id).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed.');
    },
    onSuccess: (_d, v) => {
      setError(null);
      setEdits((prev) => { const next = { ...prev }; delete next[v.id]; return next; });
      refresh();
    },
    onError: (e: Error) => setError(friendlyError(e)),
  });

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (name.length < 2) return setError('Enter a name.');
    add.mutate(name);
  }

  return (
    <section className="bg-white border border-line rounded-2xl p-5 shadow-sm">
      <h2 className="font-serif text-xl font-bold">{title}</h2>
      <form onSubmit={onAdd} className="mt-3 flex gap-2">
        <input className={inputCls} placeholder={`Add to ${title.toLowerCase()}`} value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={`New ${title}`} />
        <button type="submit" className={primaryBtn} disabled={add.isPending}><Plus className="w-4 h-4" /> Add</button>
      </form>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {loading && <Loader compact text="Loading…" />}
      <ul className="mt-4 divide-y divide-neutral-100">
        {rows?.map((r) => {
          const draft = edits[r.id] ?? r.name;
          const changed = draft.trim() !== r.name;
          return (
            <li key={r.id} className="flex items-center gap-2 py-2">
              <input
                className={`${inputCls} ${r.is_active ? '' : 'opacity-60'}`}
                value={draft}
                onChange={(e) => setEdits((prev) => ({ ...prev, [r.id]: e.target.value }))}
                aria-label={`Name of ${r.name}`}
              />
              {changed && (
                <button className={ghostBtn} onClick={() => update.mutate({ id: r.id, patch: { name: draft.trim() } })} aria-label={`Save ${r.name}`}>
                  <Check className="w-4 h-4" />
                </button>
              )}
              <button
                className="shrink-0"
                onClick={() => update.mutate({ id: r.id, patch: { is_active: !r.is_active } })}
                title={r.is_active ? 'Click to hide from new entries' : 'Click to show again'}
              >
                {r.is_active ? <Chip tone="green">Active</Chip> : <Chip tone="grey">Hidden</Chip>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ListsPage() {
  const allowed = useHasPermission('students.manage');
  const programs = usePrograms();
  const departments = useDepartments();
  if (!allowed) return <ErrorNote>You do not have permission to manage these lists.</ErrorNote>;
  return (
    <div className="space-y-5">
      <PageHeader title="Programs and departments" subtitle="These lists fill the drop-downs when you add people. Renaming updates every profile. Hide an item instead of deleting it." />
      <div className="grid lg:grid-cols-2 gap-5">
        <ListCard table="programs" title="Programs" rows={programs.data} loading={programs.isLoading} />
        <ListCard table="departments" title="Departments" rows={departments.data} loading={departments.isLoading} />
      </div>
    </div>
  );
}
