import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FIELD_TYPES, REG_MODES, fieldRow, hasChoices, settingsForm, settingsRow, tierRow,
  type Checked, type Database, type FieldForm, type FieldType, type RegMode, type SettingsForm, type TierForm,
} from '@eventhive/shared';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';
import { Chip, ErrorNote, Field, Modal, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { friendlyError } from '../lib';

type Tables = Database['public']['Tables'];
type Settings = Tables['event_registration']['Row'];
type Tier = Tables['pass_tiers']['Row'];
type Question = Tables['event_form_fields']['Row'];

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await job(); } catch (e) { setError(friendlyError(e as Error)); }
    setBusy(false);
  }
  return { busy, error, setError, run };
}

function Check({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm font-semibold">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-gold-700" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}{hint && <span className="block text-xs font-normal text-neutral-500">{hint}</span>}</span>
    </label>
  );
}

function SettingsSection({ eventId, saved }: { eventId: string; saved: Settings | null }) {
  const qc = useQueryClient();
  const [f, setF] = useState<SettingsForm>(() => settingsForm(saved));
  const [done, setDone] = useState(false);
  const { busy, error, setError, run } = useRun();
  const set = <K extends keyof SettingsForm>(k: K, v: SettingsForm[K]) => { setF((p) => ({ ...p, [k]: v })); setDone(false); };
  const own = f.mode === 'pass' || f.mode === 'form';

  const save = (e: FormEvent) => {
    e.preventDefault();
    const checked = settingsRow(f);
    if (!checked.ok) { setError(checked.error); return; }
    void run(async () => {
      const { data, error: err } = await supabase.from('event_registration')
        .upsert({ event_id: eventId, ...checked.row }, { onConflict: 'event_id' }).select('event_id');
      if (err?.code === '23514') throw new Error('Some values are not allowed. Check the link, seats and team size.');
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed.');
      await qc.invalidateQueries({ queryKey: ['registration', eventId] });
      setDone(true);
    });
  };

  return (
    <form className="space-y-3 rounded-2xl border border-line p-3" onSubmit={save} noValidate>
      <h3 className="font-semibold">Settings</h3>
      <Field label="How do people join?" hint="Opening and closing dates are under Edit on the events list.">
        <select className={inputCls} value={f.mode} onChange={(e) => set('mode', e.target.value as RegMode)}>
          {Object.entries(REG_MODES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </Field>
      {f.mode === 'external' && (
        <Field label="Link (https)"><input className={inputCls} value={f.external_url} onChange={(e) => set('external_url', e.target.value)} /></Field>
      )}
      {own && (
        <>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-semibold">Who can register</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <Check label="Students" checked={f.allow_students} onChange={(v) => set('allow_students', v)} />
              <Check label="Faculty" checked={f.allow_faculty} onChange={(v) => set('allow_faculty', v)} />
              <Check label="Guests" checked={f.allow_guests} onChange={(v) => set('allow_guests', v)} />
            </div>
            <Check label="Also allow self-entered accounts" hint="Students or faculty whose GR number was not on your list and who typed their own details." checked={f.allow_self_entered} onChange={(v) => set('allow_self_entered', v)} />
          </fieldset>
          <Check label="Team event" hint="The leader registers and adds the members. A team pays one price." checked={f.team_enabled} onChange={(v) => set('team_enabled', v)} />
          {f.team_enabled && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Smallest team (with leader)"><input type="number" className={inputCls} value={f.team_min} onChange={(e) => set('team_min', e.target.value)} /></Field>
              <Field label="Largest team (with leader)"><input type="number" className={inputCls} value={f.team_max} onChange={(e) => set('team_max', e.target.value)} /></Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Seats" hint="Empty means no limit. Lowering it never removes people who are already confirmed.">
              <input type="number" className={inputCls} value={f.capacity} onChange={(e) => set('capacity', e.target.value)} />
            </Field>
            {f.team_enabled && (
              <Field label="One seat means">
                <select className={inputCls} value={f.capacity_unit} onChange={(e) => set('capacity_unit', e.target.value as SettingsForm['capacity_unit'])}>
                  <option value="person">One person</option>
                  <option value="team">One team</option>
                </select>
              </Field>
            )}
          </div>
          <Check label="Waiting list" hint="When full, people line up and move up automatically." checked={f.waitlist_enabled} onChange={(v) => set('waitlist_enabled', v)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cancelling allowed until (IST)" hint="Empty means until the event starts.">
              <input type="datetime-local" className={inputCls} value={f.cancel_until} onChange={(e) => set('cancel_until', e.target.value)} />
            </Field>
            <Field label="Hours to pay" hint="How long a paid seat is held. Empty uses the site setting.">
              <input type="number" className={inputCls} value={f.hold_hours} onChange={(e) => set('hold_hours', e.target.value)} />
            </Field>
          </div>
        </>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex items-center gap-3">
        <button type="submit" className={primaryBtn} disabled={busy}>Save settings</button>
        {done && <span role="status" className="text-sm font-semibold text-emerald-700">Saved.</span>}
      </div>
    </form>
  );
}

interface RowsProps<R, F> {
  table: 'pass_tiers' | 'event_form_fields';
  eventId: string;
  title: string;
  note: string;
  addLabel: string;
  inUse: string;
  duplicate: string;
  blank: (sort: number) => F;
  toForm: (row: R) => F;
  check: (form: F) => Checked<object>;
  summary: (row: R) => ReactNode;
  fields: (form: F, set: (patch: Partial<F>) => void) => ReactNode;
}

/** A small list with add, edit and remove, used for pass levels and for questions. */
function Rows<R extends { id: string; sort: number; is_active: boolean }, F>(p: RowsProps<R, F>) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<{ id?: string; form: F } | null>(null);
  const { busy, error, setError, run } = useRun();
  const from = () => supabase.from(p.table as 'pass_tiers');
  const rows = useQuery({
    queryKey: [p.table, p.eventId],
    queryFn: async () => {
      const { data, error: err } = await from().select('*').eq('event_id', p.eventId).order('sort');
      if (err) throw err;
      return data as unknown as R[];
    },
  });
  const form = draft?.form ?? p.blank(Math.max(0, ...(rows.data ?? []).map((r) => r.sort)) + 10);
  const refresh = () => qc.invalidateQueries({ queryKey: [p.table, p.eventId] });
  const stop = () => { setDraft(null); setError(null); };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const checked = p.check(form);
    if (!checked.ok) { setError(checked.error); return; }
    void run(async () => {
      const id = draft?.id;
      const { data, error: err } = id
        ? await from().update(checked.row as never).eq('id', id).select('id')
        : await from().insert({ ...checked.row, event_id: p.eventId } as never).select('id');
      if (err?.code === '23505') throw new Error(p.duplicate);
      if (err) throw err;
      if (!data?.length) throw new Error('Not allowed, or it was removed meanwhile.');
      setDraft(null);
      await refresh();
    });
  };
  const remove = (id: string) => run(async () => {
    const { data, error: err } = await from().delete().eq('id', id).select('id');
    if (err?.code === '23503') throw new Error(p.inUse);
    if (err) throw err;
    if (!data?.length) throw new Error('Not allowed.');
    if (draft?.id === id) setDraft(null);
    await refresh();
  });

  return (
    <section className="space-y-2 rounded-2xl border border-line p-3">
      <h3 className="font-semibold">{p.title}</h3>
      <p className="text-xs text-neutral-500">{p.note}</p>
      {rows.error && <ErrorNote>{friendlyError(rows.error)}</ErrorNote>}
      {rows.data?.map((r) => (
        <div key={r.id} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{p.summary(r)}</span>
          {!r.is_active && <Chip tone="grey">off</Chip>}
          <button type="button" className={ghostBtn} onClick={() => { setDraft({ id: r.id, form: p.toForm(r) }); setError(null); }}>Edit</button>
          <button type="button" className={ghostBtn} disabled={busy} onClick={() => window.confirm('Remove this?') && void remove(r.id)}>Remove</button>
        </div>
      ))}
      <form className="grid gap-2 border-t border-line pt-3" onSubmit={save} noValidate>
        {p.fields(form, (patch) => setDraft({ id: draft?.id, form: { ...form, ...patch } }))}
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryBtn} disabled={busy || !rows.data}>{draft?.id ? 'Save changes' : p.addLabel}</button>
          {draft?.id && <button type="button" className={ghostBtn} onClick={stop}>Stop editing</button>}
        </div>
      </form>
    </section>
  );
}

const text = (value: string, onChange: (v: string) => void, extra?: { type?: 'number'; placeholder?: string }) =>
  <input className={inputCls} value={value} onChange={(e) => onChange(e.target.value)} {...extra} />;

function Tiers({ eventId }: { eventId: string }) {
  return (
    <Rows<Tier, TierForm>
      table="pass_tiers" eventId={eventId} title="Pass levels" addLabel="Add level"
      note="With no level switched on, registration is free. The price is for one registration, so a team pays once."
      inUse="People have already registered with this level. Edit it and switch it off instead."
      duplicate="Two levels cannot have the same name."
      blank={(sort) => ({ name: '', benefits: '', price_inr: '0', is_active: true, sort: String(sort) })}
      toForm={(r) => ({ name: r.name, benefits: r.benefits.join('\n'), price_inr: String(r.price_inr), is_active: r.is_active, sort: String(r.sort) })}
      check={tierRow}
      summary={(r) => <><b>{r.name}</b> {r.price_inr ? `₹${r.price_inr.toLocaleString('en-IN')}` : 'Free'}</>}
      fields={(f, set) => (
        <>
          <Field label="Level name">{text(f.name, (name) => set({ name }), { placeholder: 'Normal' })}</Field>
          <Field label="Price in ₹ (0 = free)" hint={Number(f.price_inr) > 0 ? 'Paid passes cannot be booked yet. Booking opens when the payments step is built.' : undefined}>
            {text(f.price_inr, (price_inr) => set({ price_inr }), { type: 'number' })}
          </Field>
          <Field label="Benefits, one per line"><textarea className={inputCls} rows={3} value={f.benefits} onChange={(e) => set({ benefits: e.target.value })} /></Field>
          <Field label="Order (small comes first)">{text(f.sort, (sort) => set({ sort }), { type: 'number' })}</Field>
          <Check label="Switched on" checked={f.is_active} onChange={(is_active) => set({ is_active })} />
        </>
      )}
    />
  );
}

function Questions({ eventId }: { eventId: string }) {
  return (
    <Rows<Question, FieldForm>
      table="event_form_fields" eventId={eventId} title="Form questions" addLabel="Add question"
      note="Name, GR number, email and phone come from the account, so do not ask for them again."
      inUse="This question is in use, so it cannot be removed."
      duplicate="This question already exists."
      blank={(sort) => ({ label: '', field_type: 'text', help_text: '', options: '', is_required: false, is_active: true, sort: String(sort) })}
      toForm={(r) => ({ label: r.label, field_type: r.field_type, help_text: r.help_text ?? '', options: r.options.join('\n'), is_required: r.is_required, is_active: r.is_active, sort: String(r.sort) })}
      check={fieldRow}
      summary={(r) => <><b>{r.label}</b> <span className="text-neutral-500">{FIELD_TYPES[r.field_type]}{r.is_required ? ', required' : ''}</span></>}
      fields={(f, set) => (
        <>
          <Field label="Question">{text(f.label, (label) => set({ label }))}</Field>
          <Field label="Answer type">
            <select className={inputCls} value={f.field_type} onChange={(e) => set({ field_type: e.target.value as FieldType })}>
              {Object.entries(FIELD_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </Field>
          {hasChoices(f.field_type) && (
            <Field label="Choices, one per line" hint={f.field_type === 'checkbox' ? 'Leave empty for a single tick box, such as “I accept the rules”.' : undefined}>
              <textarea className={inputCls} rows={3} value={f.options} onChange={(e) => set({ options: e.target.value })} />
            </Field>
          )}
          <Field label="Help text (optional)">{text(f.help_text, (help_text) => set({ help_text }))}</Field>
          <Field label="Order (small comes first)">{text(f.sort, (sort) => set({ sort }), { type: 'number' })}</Field>
          <Check label="Required" checked={f.is_required} onChange={(is_required) => set({ is_required })} />
          <Check label="Shown on the form" checked={f.is_active} onChange={(is_active) => set({ is_active })} />
        </>
      )}
    />
  );
}

export function EventRegistration({ id, title, onClose }: { id: string; title: string; onClose: () => void }) {
  const saved = useQuery({
    queryKey: ['registration', id],
    queryFn: async () => {
      const { data, error } = await supabase.from('event_registration').select('*').eq('event_id', id).maybeSingle();
      if (error) throw error;
      return data;
    },
    // Always read the latest row when the popup opens: the form is filled from it once.
    gcTime: 0,
  });
  const own = saved.data?.mode === 'pass' || saved.data?.mode === 'form';
  return (
    <Modal title={`Registration: ${title}`} onClose={onClose} wide>
      <div className="space-y-4">
        {saved.isLoading && <Loader compact text="Loading…" />}
        {saved.error && <ErrorNote>{friendlyError(saved.error)}</ErrorNote>}
        {saved.data !== undefined && <SettingsSection eventId={id} saved={saved.data} />}
        {own && <><Tiers eventId={id} /><Questions eventId={id} /></>}
        {saved.data !== undefined && !own && <p className="text-sm text-neutral-500">To add pass levels and form questions, choose pass booking or registration form above and save.</p>}
      </div>
    </Modal>
  );
}
