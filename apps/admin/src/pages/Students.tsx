import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Power, Search, Trash2 } from 'lucide-react';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';
import { PersonForm, type PersonRow } from '../components/PersonForm';
import { Chip, ErrorNote, Modal, PageHeader, ghostBtn, inputCls, primaryBtn, selectCls } from '../components/ui';
import { friendlyError, useDepartments, useHasPermission, usePrograms } from '../lib';

const PAGE_SIZE = 25;
type KindFilter = 'all' | 'student' | 'faculty';
type StatusFilter = 'all' | 'not_signed_up' | 'signed_up' | 'inactive';

export function StudentsPage() {
  const allowed = useHasPermission('students.manage');
  const qc = useQueryClient();
  const programs = usePrograms();
  const departments = useDepartments();
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<PersonRow | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PersonRow | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const q = search.replace(/[%,()*\\]/g, ' ').trim();
  const list = useQuery({
    enabled: allowed,
    queryKey: ['registry', { q, kind, status, page }],
    queryFn: async () => {
      let query = supabase
        .from('registry_people')
        .select('id, gr_number, kind, full_name, date_of_birth, gender, program_id, department_id, email, phone, is_active, claimed_by', { count: 'exact' })
        .order('gr_number')
        .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
      if (q) query = query.or(`gr_number.ilike.%${q}%,full_name.ilike.%${q}%,email.ilike.%${q}%`);
      if (kind !== 'all') query = query.eq('kind', kind);
      if (status === 'not_signed_up') query = query.is('claimed_by', null).eq('is_active', true);
      if (status === 'signed_up') query = query.not('claimed_by', 'is', null);
      if (status === 'inactive') query = query.eq('is_active', false);
      const { data, error, count } = await query;
      if (error) throw error;
      return { rows: data as PersonRow[], total: count ?? 0 };
    },
  });

  const programName = useMemo(() => new Map((programs.data ?? []).map((p) => [p.id, p.name])), [programs.data]);
  const departmentName = useMemo(() => new Map((departments.data ?? []).map((p) => [p.id, p.name])), [departments.data]);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['registry'] });

  const toggleActive = useMutation({
    mutationFn: async (p: PersonRow) => {
      const { data, error } = await supabase.from('registry_people').update({ is_active: !p.is_active }).eq('id', p.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Not allowed.');
    },
    onSuccess: () => { setActionError(null); refresh(); },
    onError: (e: Error) => setActionError(friendlyError(e)),
  });
  const remove = useMutation({
    mutationFn: async (p: PersonRow) => {
      const { data, error } = await supabase.from('registry_people').delete().eq('id', p.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('This person has signed up, so the record cannot be deleted. Make them inactive instead.');
    },
    onSuccess: () => { setDeleting(null); setActionError(null); refresh(); },
    onError: (e: Error) => { setDeleting(null); setActionError(friendlyError(e)); },
  });

  if (!allowed) return <ErrorNote>You do not have permission to manage students.</ErrorNote>;

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const statusChip = (p: PersonRow) =>
    !p.is_active ? <Chip tone="red">Inactive</Chip> : p.claimed_by ? <Chip tone="green">Signed up</Chip> : <Chip tone="amber">Not signed up</Chip>;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Students and faculty"
        subtitle="People who are allowed to sign up with their GR number."
        action={<button className={primaryBtn} onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> Add person</button>}
      />

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input className={`${inputCls} pl-9`} placeholder="Search GR number, name or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
        </div>
        <select className={selectCls} value={kind} onChange={(e) => { setKind(e.target.value as KindFilter); setPage(0); }} aria-label="Type">
          <option value="all">All types</option><option value="student">Students</option><option value="faculty">Faculty</option>
        </select>
        <select className={selectCls} value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(0); }} aria-label="Status">
          <option value="all">All status</option><option value="not_signed_up">Not signed up</option><option value="signed_up">Signed up</option><option value="inactive">Inactive</option>
        </select>
      </div>

      {actionError && <ErrorNote>{actionError}</ErrorNote>}
      {list.error && <ErrorNote>Could not load the list: {friendlyError(list.error as Error)}</ErrorNote>}
      {list.isLoading && <Loader text="Loading students…" />}

      {list.data && (
        <div className="bg-white border border-line rounded-2xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-neutral-500 border-b border-line">
              <tr>
                <th className="px-4 py-3 font-semibold">GR number</th>
                <th className="px-3 font-semibold">Name</th>
                <th className="px-3 font-semibold">Program / Department</th>
                <th className="px-3 font-semibold">Email</th>
                <th className="px-3 font-semibold">Status</th>
                <th className="px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.data.rows.map((p) => (
                <tr key={p.id} className="border-b border-neutral-100 last:border-0">
                  <td className="px-4 py-3 font-mono text-xs font-semibold">{p.gr_number}</td>
                  <td className="px-3">
                    <div className="font-semibold">{p.full_name}</div>
                    <div className="text-xs text-neutral-500 capitalize">{p.kind}</div>
                  </td>
                  <td className="px-3">
                    <div>{p.program_id ? programName.get(p.program_id) : '—'}</div>
                    <div className="text-xs text-neutral-500">{departmentName.get(p.department_id)}</div>
                  </td>
                  <td className="px-3 text-neutral-600">{p.email}</td>
                  <td className="px-3">{statusChip(p)}</td>
                  <td className="px-4">
                    <div className="flex justify-end gap-1">
                      <button className="p-2 rounded-lg hover:bg-neutral-100" title="Edit" aria-label={`Edit ${p.gr_number}`} onClick={() => setEditing(p)}><Pencil className="w-4 h-4" /></button>
                      <button className="p-2 rounded-lg hover:bg-neutral-100" title={p.is_active ? 'Make inactive' : 'Make active'} aria-label={`Toggle ${p.gr_number}`} onClick={() => toggleActive.mutate(p)}><Power className="w-4 h-4" /></button>
                      {!p.claimed_by && (
                        <button className="p-2 rounded-lg hover:bg-rose-50 text-rose-700" title="Delete" aria-label={`Delete ${p.gr_number}`} onClick={() => setDeleting(p)}><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {list.data.rows.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-neutral-500">{q || kind !== 'all' || status !== 'all' ? 'No one matches these filters.' : 'No one added yet. Use “Add person” to start.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {list.data && total > PAGE_SIZE && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">{total} people</span>
          <div className="flex items-center gap-2">
            <button className={ghostBtn} disabled={page === 0} onClick={() => setPage((x) => x - 1)}>Previous</button>
            <span>Page {page + 1} of {pages}</span>
            <button className={ghostBtn} disabled={page + 1 >= pages} onClick={() => setPage((x) => x + 1)}>Next</button>
          </div>
        </div>
      )}

      {editing && (
        <PersonForm person={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />
      )}
      {deleting && (
        <Modal title="Delete this person?" onClose={() => setDeleting(null)}>
          <p className="text-sm text-neutral-700">
            <b>{deleting.full_name}</b> ({deleting.gr_number}) will be removed from the list. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2 mt-5">
            <button className={ghostBtn} onClick={() => setDeleting(null)}>Cancel</button>
            <button className="px-4 py-2.5 rounded-xl bg-rose-600 text-white text-sm font-bold disabled:opacity-50" disabled={remove.isPending} onClick={() => remove.mutate(deleting)}>
              {remove.isPending ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
