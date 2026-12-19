import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { isValidGr, normalizeGr } from '@eventhive/shared';
import { supabase } from '../supabase';
import { friendlyError, useDepartments, usePrograms } from '../lib';
import { ErrorNote, Field, Modal, inputCls, primaryBtn, ghostBtn } from './ui';

export interface PersonRow {
  id: string;
  gr_number: string;
  kind: 'student' | 'faculty';
  full_name: string;
  date_of_birth: string;
  gender: 'male' | 'female' | 'other';
  program_id: string | null;
  department_id: string;
  email: string;
  phone: string | null;
  is_active: boolean;
  claimed_by: string | null;
}

export interface PersonDraft {
  kind: 'student' | 'faculty';
  gr_number: string;
  full_name: string;
  date_of_birth: string;
  gender: 'male' | 'female' | 'other' | '';
  program_id: string;
  department_id: string;
  email: string;
  phone: string;
  is_active: boolean;
}

export const emptyDraft: PersonDraft = {
  kind: 'student', gr_number: '', full_name: '', date_of_birth: '', gender: '',
  program_id: '', department_id: '', email: '', phone: '', is_active: true,
};

const draftFromRow = (p: PersonRow): PersonDraft => ({
  kind: p.kind, gr_number: p.gr_number, full_name: p.full_name, date_of_birth: p.date_of_birth, gender: p.gender,
  program_id: p.program_id ?? '', department_id: p.department_id, email: p.email, phone: p.phone ?? '', is_active: p.is_active,
});

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function PersonForm({ person, initial, onClose, onSaved }: {
  person?: PersonRow | null;
  initial?: Partial<PersonDraft>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const programs = usePrograms();
  const departments = useDepartments();
  const [d, setD] = useState<PersonDraft>(() => (person ? draftFromRow(person) : { ...emptyDraft, ...initial }));
  const [formError, setFormError] = useState<string | null>(null);
  const claimed = !!person?.claimed_by;

  const programOptions = useMemo(
    () => (programs.data ?? []).filter((p) => p.is_active || p.id === d.program_id),
    [programs.data, d.program_id],
  );
  const departmentOptions = useMemo(
    () => (departments.data ?? []).filter((p) => p.is_active || p.id === d.department_id),
    [departments.data, d.department_id],
  );

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        gr_number: normalizeGr(d.gr_number),
        kind: d.kind,
        full_name: d.full_name.trim(),
        date_of_birth: d.date_of_birth,
        gender: d.gender as 'male' | 'female' | 'other',
        program_id: d.kind === 'student' ? d.program_id : null,
        department_id: d.department_id,
        email: d.email.trim().toLowerCase(),
        phone: d.phone.trim() || null,
        is_active: d.is_active,
      };
      const res = person
        ? await supabase.from('registry_people').update(payload).eq('id', person.id).select('id')
        : await supabase.from('registry_people').insert(payload).select('id');
      if (res.error) throw res.error;
      if (!res.data || res.data.length === 0) throw new Error('Not allowed. You need the students permission and 2-step login.');
    },
    onSuccess: onSaved,
    onError: (e: Error) => setFormError(friendlyError(e)),
  });

  function validate(): string | null {
    if (!isValidGr(d.gr_number)) return 'GR number must be 2 to 30 letters or digits (dot, dash and underscore allowed).';
    if (d.full_name.trim().length < 2) return 'Enter the full name.';
    if (!d.date_of_birth) return 'Enter the date of birth.';
    if (!d.gender) return 'Select the gender.';
    if (d.kind === 'student' && !d.program_id) return 'Select the program.';
    if (!d.department_id) return 'Select the department.';
    if (!EMAIL.test(d.email.trim())) return 'Enter a valid email. The one-time code is sent here.';
    return null;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const problem = validate();
    if (problem) return setFormError(problem);
    setFormError(null);
    save.mutate();
  }

  const set = <K extends keyof PersonDraft>(k: K, v: PersonDraft[K]) => {
    setFormError(null);
    setD((prev) => ({ ...prev, [k]: v }));
  };

  return (
    <Modal title={person ? 'Edit person' : 'Add student or faculty'} onClose={onClose} wide>
      <form onSubmit={onSubmit} className="space-y-4">
        {claimed && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm px-3 py-2">
            This person has signed up. The GR number is locked. Other changes also update their profile.
          </p>
        )}
        <div className="flex gap-2">
          {(['student', 'faculty'] as const).map((k) => (
            <button
              key={k}
              type="button"
              disabled={claimed}
              onClick={() => set('kind', k)}
              aria-pressed={d.kind === k}
              className={`flex-1 py-2.5 rounded-xl border text-sm font-semibold capitalize ${d.kind === k ? 'border-gold-700 bg-amber-50 text-gold-900' : 'border-line bg-white'} disabled:opacity-60`}
            >
              {k}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="GR number" hint="Stored in capitals without spaces.">
            <input className={inputCls} value={d.gr_number} onChange={(e) => set('gr_number', e.target.value)} disabled={claimed} autoFocus />
          </Field>
          <Field label="Full name">
            <input className={inputCls} value={d.full_name} onChange={(e) => set('full_name', e.target.value)} />
          </Field>
          <Field label="Date of birth">
            <input type="date" className={inputCls} value={d.date_of_birth} onChange={(e) => set('date_of_birth', e.target.value)} />
          </Field>
          <Field label="Gender">
            <select className={inputCls} value={d.gender} onChange={(e) => set('gender', e.target.value as PersonDraft['gender'])}>
              <option value="">Select</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </Field>
          {d.kind === 'student' && (
            <Field label="Program">
              <select className={inputCls} value={d.program_id} onChange={(e) => set('program_id', e.target.value)}>
                <option value="">Select</option>
                {programOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Department">
            <select className={inputCls} value={d.department_id} onChange={(e) => set('department_id', e.target.value)}>
              <option value="">Select</option>
              {departmentOptions.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Email" hint="The sign-up code and password reset go here.">
            <input type="email" className={inputCls} value={d.email} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="Phone (optional)">
            <input className={inputCls} value={d.phone} onChange={(e) => set('phone', e.target.value)} />
          </Field>
        </div>

        {person && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={d.is_active} onChange={(e) => set('is_active', e.target.checked)} className="w-4 h-4 accent-[#b8860b]" />
            Active (inactive people cannot sign up or log in)
          </label>
        )}

        {formError && <ErrorNote>{formError}</ErrorNote>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={ghostBtn}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={primaryBtn}>{save.isPending ? 'Saving…' : person ? 'Save changes' : 'Add person'}</button>
        </div>
      </form>
    </Modal>
  );
}
