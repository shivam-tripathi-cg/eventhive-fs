import { useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { ErrorNote, Field, Modal, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { friendlyError, useHasPermission } from '../lib';
import { upload } from './Events';

type Row = Record<string, unknown>;
type Table = 'event_sections' | 'event_people' | 'event_media';
type Def = { key: string; label: string; type?: 'area' | 'image' | 'select'; options?: string[] };

const KINDS = ['about', 'schedule', 'rules', 'perks', 'amenities', 'prizes', 'sponsors', 'faqs', 'custom'];
// Sections whose lines have parts separated by "|".
const PARTS: Record<string, string[]> = { schedule: ['time', 'title', 'desc'], faqs: ['q', 'a'], sponsors: ['name', 'logo_url', 'link'] };
const DEFS: Record<Table, { title: string; fields: Def[] }> = {
  event_sections: { title: 'Sections', fields: [
    { key: 'kind', label: 'Kind', type: 'select', options: KINDS },
    { key: 'title', label: 'Heading' },
    { key: 'body', label: 'Text', type: 'area' },
    { key: 'items', label: 'List, one per line. Schedule: time | title | details. FAQs: question | answer. Sponsors: name | logo link | website', type: 'area' },
  ] },
  event_people: { title: 'People', fields: [{ key: 'name', label: 'Name' }, { key: 'role', label: 'Role' }, { key: 'photo_url', label: 'Photo', type: 'image' }] },
  event_media: { title: 'Gallery', fields: [
    { key: 'kind', label: 'Kind', type: 'select', options: ['image', 'youtube'] },
    { key: 'url', label: 'Image, or YouTube link', type: 'image' },
    { key: 'caption', label: 'Caption' },
  ] },
};

const toText = (kind: string, items: unknown) =>
  (Array.isArray(items) ? items : []).map((i) => (typeof i === 'string' ? i : (PARTS[kind] ?? []).map((k) => (i as Record<string, string>)[k] ?? '').join(' | '))).join('\n');
const toItems = (kind: string, text: string) =>
  text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const keys = PARTS[kind];
    if (!keys) return l;
    const parts = l.split('|').map((p) => p.trim());
    const item = Object.fromEntries(keys.map((k, n) => [k, parts[n] ?? '']));
    if ([item.logo_url, item.link].some((u) => u && !u.startsWith('https://'))) throw new Error('Sponsor links must start with https://');
    return item;
  });

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await job(); } catch (e) { setError(friendlyError(e as Error)); }
    setBusy(false);
  }
  return { busy, error, run };
}

function ChildList({ table, eventId }: { table: Table; eventId: string }) {
  const qc = useQueryClient();
  const def = DEFS[table];
  const empty: Record<string, string> = { kind: def.fields[0]!.options?.[0] ?? '', sort: '100' };
  const [f, setF] = useState(empty);
  const { busy, error, run } = useRun();
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const from = () => supabase.from(table as 'event_sections');
  const rows = useQuery({
    queryKey: [table, eventId],
    queryFn: async () => {
      const { data, error: err } = await from().select('*').eq('event_id', eventId).order('sort');
      if (err) throw err;
      return data as unknown as Row[];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: [table, eventId] });

  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const values: Row = Object.fromEntries(def.fields.map((d) => [d.key, (f[d.key] ?? '').trim() || null]));
      values.sort = f.sort?.trim() ? Math.round(Number(f.sort)) : 100;
      if (table === 'event_sections') values.items = toItems(f.kind!, f.items ?? '');
      if (table === 'event_media' && f.kind === 'youtube' && !/^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(f.url ?? '')) throw new Error('Paste a full https YouTube link.');
      const { error: err } = f.id
        ? await from().update(values as never).eq('id', f.id)
        : await from().insert({ ...values, event_id: eventId } as never);
      if (err?.code === '23514' || err?.code === '23502') throw new Error('Some details are missing or too long.');
      if (err) throw err;
      setF(empty);
      await refresh();
    });
  };
  const edit = (r: Row) => setF(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === 'items' ? toText(String(r.kind), v) : String(v ?? '')])));
  const remove = (id: string) => run(async () => {
    const { error: err } = await from().delete().eq('id', id);
    if (err) throw err;
    await refresh();
  });

  return (
    <section className="space-y-2 rounded-2xl border border-line p-3">
      <h3 className="font-semibold">{def.title}</h3>
      {rows.error && <ErrorNote>{friendlyError(rows.error)}</ErrorNote>}
      {rows.data?.map((r) => (
        <div key={String(r.id)} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{String(r.title || r.name || r.caption || r.kind)}</span>
          <button type="button" className={ghostBtn} onClick={() => edit(r)}>Edit</button>
          <button type="button" className={ghostBtn} disabled={busy} onClick={() => window.confirm('Remove this?') && void remove(String(r.id))}>Remove</button>
        </div>
      ))}
      <form className="grid gap-2" onSubmit={save}>
        {def.fields.map((d) => (
          <Field key={d.key} label={d.label}>
            {d.type === 'select' ? (
              <select className={inputCls} value={f[d.key]} onChange={(e) => set(d.key, e.target.value)}>{d.options!.map((o) => <option key={o}>{o}</option>)}</select>
            ) : d.type === 'area' ? (
              <textarea className={inputCls} rows={3} value={f[d.key] ?? ''} onChange={(e) => set(d.key, e.target.value)} />
            ) : (
              <>
                <input className={inputCls} value={f[d.key] ?? ''} onChange={(e) => set(d.key, e.target.value)} />
                {d.type === 'image' && <input type="file" accept="image/*" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void run(async () => set(d.key, await upload(file))); }} />}
              </>
            )}
          </Field>
        ))}
        <Field label="Order (small comes first)"><input type="number" className={inputCls} value={f.sort ?? '100'} onChange={(e) => set('sort', e.target.value)} /></Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" className={primaryBtn} disabled={busy}>{f.id ? 'Save changes' : 'Add'}</button>
      </form>
    </section>
  );
}

function Trending({ eventId, published }: { eventId: string; published: boolean }) {
  const canFeature = useHasPermission('content.manage');
  const qc = useQueryClient();
  const { busy, error, run } = useRun();
  const [draft, setDraft] = useState<{ headline: string; features: string } | null>(null);
  const info = useQuery({
    queryKey: ['trending', eventId],
    queryFn: async () => {
      const event = await supabase.from('events').select('featured_headline, key_features').eq('id', eventId).single();
      if (event.error) throw event.error;
      const setting = await supabase.from('site_settings').select('value').eq('key', 'featured_event_id').single();
      if (setting.error) throw setting.error;
      return { ...event.data, featured: setting.data.value === eventId };
    },
  });
  if (!info.data) return info.error ? <ErrorNote>{friendlyError(info.error)}</ErrorNote> : null;
  const headline = draft?.headline ?? info.data.featured_headline ?? '';
  const features = draft?.features ?? info.data.key_features.join('\n');
  const reload = () => qc.invalidateQueries({ queryKey: ['trending'] });

  const save = () => run(async () => {
    const { error: err } = await supabase.from('events').update({ featured_headline: headline.trim() || null, key_features: features.split('\n').map((s) => s.trim()).filter(Boolean) }).eq('id', eventId);
    if (err) throw new Error(err.code === '23514' ? 'Up to 6 key features; headline up to 160 letters.' : err.message);
    await reload();
  });
  const feature = (on: boolean) => run(async () => {
    const { data, error: err } = await supabase.from('site_settings').update({ value: on ? eventId : null }).eq('key', 'featured_event_id').select('key');
    if (err) throw err;
    if (!data?.length) throw new Error('Not allowed.');
    await reload();
  });

  return (
    <section className="space-y-2 rounded-2xl border border-line p-3">
      <h3 className="font-semibold">Trending {info.data.featured && '(this event is trending now)'}</h3>
      <Field label="Headline"><input className={inputCls} value={headline} onChange={(e) => setDraft({ features, headline: e.target.value })} /></Field>
      <Field label="Key features, one per line (max 6)"><textarea className={inputCls} rows={3} value={features} onChange={(e) => setDraft({ headline, features: e.target.value })} /></Field>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ghostBtn} disabled={busy} onClick={() => void save()}>Save text</button>
        {canFeature && (info.data.featured
          ? <button type="button" className={ghostBtn} disabled={busy} onClick={() => void feature(false)}>Remove from trending</button>
          : <button type="button" className={primaryBtn} disabled={busy || !published} onClick={() => void feature(true)}>Make trending</button>)}
      </div>
    </section>
  );
}

export function EventContent({ id, title, published, onClose }: { id: string; title: string; published: boolean; onClose: () => void }) {
  return (
    <Modal title={`Content: ${title}`} onClose={onClose} wide>
      <div className="space-y-4">
        <Trending eventId={id} published={published} />
        {(['event_sections', 'event_people', 'event_media'] as const).map((t) => <ChildList key={t} table={t} eventId={id} />)}
      </div>
    </Modal>
  );
}
