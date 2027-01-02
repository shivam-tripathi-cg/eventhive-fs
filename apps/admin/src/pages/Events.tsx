import { useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { fromIstInput, toIstInput } from '@eventhive/shared';
import { supabase } from '../supabase';
import { Loader } from '../components/Loader';
import { Chip, ErrorNote, Field, Modal, PageHeader, ghostBtn, inputCls, primaryBtn } from '../components/ui';
import { friendlyError, useCategories, useHasPermission } from '../lib';
import { ListCard } from './Lists';
import { EventContent } from './EventContent';
import { EventRegistration } from './EventRegistration';

// created_by / updated_by are not readable, so columns are always listed.
const COLS = 'id, slug, title, tagline, summary, category_id, event_type, status, starts_at, ends_at, registration_opens_at, registration_closes_at, venue, address, map_url, card_image_url, banner_url, organizer, updated_at';
const TEXT = [['title', 'Title'], ['slug', 'Link name (small letters, numbers, hyphens)'], ['event_type', 'Type (e.g. Fest, Seminar)'], ['tagline', 'Tagline'], ['venue', 'Venue'], ['address', 'Address'], ['map_url', 'Map link (https)'], ['organizer', 'Organizer']] as const;
const DATES = [['starts_at', 'Starts'], ['ends_at', 'Ends'], ['registration_opens_at', 'Registration opens'], ['registration_closes_at', 'Registration closes']] as const;
const IMAGES = [['card_image_url', 'Card image'], ['banner_url', 'Banner image']] as const;
const KEYS = [...TEXT, ...DATES, ...IMAGES].map(([k]) => k as string).concat('summary', 'category_id');

type Form = Record<string, string>;
type Status = 'draft' | 'published' | 'cancelled';

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
const isDate = (k: string) => DATES.some(([d]) => d === k);

/** Shrinks the picture in the browser (max 1600px, WebP) before upload, to save storage. */
export async function upload(file: File): Promise<string> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / img.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  let blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.82));
  // Safari cannot write WebP and returns a large PNG instead: use JPEG there.
  if (blob && blob.type !== 'image/webp') {
    const ctx = canvas.getContext('2d')!;
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  }
  if (!blob) throw new Error('This image could not be read.');
  const ext = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  const path = `events/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from('event-media').upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error) throw error;
  return supabase.storage.from('event-media').getPublicUrl(path).data.publicUrl;
}

function Editor({ event, onClose }: { event: Form; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(event);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const categories = useCategories();

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await job(); } catch (e) { setError(friendlyError(e as Error)); }
    setBusy(false);
  }
  const done = () => { void qc.invalidateQueries({ queryKey: ['events'] }); onClose(); };

  const save = (status: Status) => run(async () => {
    const values = Object.fromEntries(KEYS.map((k) => {
      const v = (f[k] ?? '').trim();
      return [k, v ? (isDate(k) ? fromIstInput(v) : v) : null];
    }));
    const row = { ...values, title: f.title?.trim() ?? '', slug: f.slug || slugify(f.title ?? ''), status };
    const query = f.id ? supabase.from('events').update(row).eq('id', f.id) : supabase.from('events').insert(row);
    const { data, error: err } = await query.select('id');
    if (err?.code === '23505') throw new Error('Another event already uses this link name. Change the link name.');
    if (err?.code === '23514') throw new Error('Check the details. Publishing needs category, summary, venue, start and end; end must be after start; links must be https.');
    if (err) throw err;
    if (!data?.length) throw new Error('Not allowed.');
    done();
  });
  const remove = () => run(async () => {
    const { data, error: err } = await supabase.from('events').delete().eq('id', f.id!).select('id');
    if (err) throw err;
    if (!data?.length) throw new Error('Only a draft can be deleted.');
    done();
  });

  const status = (f.status || 'draft') as Status;
  return (
    <Modal title={f.id ? 'Edit event' : 'New event'} onClose={onClose} wide>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(status); }}>
        {TEXT.map(([k, label]) => (
          <Field key={k} label={label}><input className={inputCls} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
        ))}
        <Field label="Category">
          <select className={inputCls} value={f.category_id ?? ''} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">Choose…</option>
            {categories.data?.filter((c) => c.is_active || c.id === f.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        {DATES.map(([k, label]) => (
          <Field key={k} label={`${label} (IST)`}><input type="datetime-local" className={inputCls} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Field>
        ))}
        <div className="sm:col-span-2">
          <Field label="Short summary"><textarea className={inputCls} rows={3} maxLength={400} value={f.summary ?? ''} onChange={(e) => set('summary', e.target.value)} /></Field>
        </div>
        {IMAGES.map(([k, label]) => (
          <Field key={k} label={label}>
            {f[k] && <img src={f[k]} alt="" className="mb-2 h-28 w-full rounded-xl object-cover" />}
            <input type="file" accept="image/*" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void run(async () => set(k, await upload(file))); }} />
          </Field>
        ))}
        {error && <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div>}
        <div className="sm:col-span-2 flex flex-wrap gap-2">
          <button type="submit" className={ghostBtn} disabled={busy}>Save</button>
          {status !== 'published' && <button type="button" className={primaryBtn} disabled={busy} onClick={() => void save('published')}>Publish</button>}
          {status !== 'draft' && <button type="button" className={ghostBtn} disabled={busy} onClick={() => void save('draft')}>Move to draft</button>}
          {status === 'published' && <button type="button" className={ghostBtn} disabled={busy} onClick={() => window.confirm('Cancel this event?') && void save('cancelled')}>Cancel event</button>}
          {f.id && status === 'draft' && <button type="button" className={ghostBtn} disabled={busy} onClick={() => window.confirm('Delete this draft?') && void remove()}>Delete</button>}
        </div>
      </form>
    </Modal>
  );
}

export function EventsPage() {
  const allowed = useHasPermission('events.manage');
  const [editing, setEditing] = useState<Form | null>(null);
  const [content, setContent] = useState<Record<string, string | null> | null>(null);
  const [registration, setRegistration] = useState<{ id: string; title: string } | null>(null);
  const [managing, setManaging] = useState(false);
  const categories = useCategories();
  const events = useQuery({
    queryKey: ['events'],
    enabled: allowed,
    queryFn: async () => {
      const { data, error } = await supabase.from('events').select(COLS).order('updated_at', { ascending: false });
      if (error) throw error;
      return data as unknown as Record<string, string | null>[];
    },
  });
  if (!allowed) return <ErrorNote>You do not have permission to manage events.</ErrorNote>;
  const open = (row: Record<string, string | null>) =>
    setEditing(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v && isDate(k) ? toIstInput(v) : v ?? ''])));

  return (
    <div className="space-y-5">
      <PageHeader title="Events" subtitle="Drafts are visible only here. Times are in IST." action={<div className="flex gap-2"><button className={ghostBtn} onClick={() => setManaging(true)}>Categories</button><button className={primaryBtn} onClick={() => setEditing({})}><Plus className="w-4 h-4" /> New event</button></div>} />
      {events.isLoading && <Loader compact text="Loading…" />}
      {events.error && <ErrorNote>{friendlyError(events.error)}</ErrorNote>}
      {events.data?.length === 0 && <p className="text-sm text-neutral-500">No events yet.</p>}
      <ul className="divide-y divide-neutral-100 rounded-2xl border border-line bg-white">
        {events.data?.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-[12rem] flex-1">
              <p className="truncate font-semibold">{e.title}</p>
              <p className="text-xs text-neutral-500">{e.starts_at ? `${toIstInput(e.starts_at).replace('T', ' ')} IST` : 'Date not set'}</p>
            </div>
            <Chip tone={e.status === 'published' ? 'green' : e.status === 'cancelled' ? 'red' : 'grey'}>{e.status}</Chip>
            <button className={ghostBtn} onClick={() => setRegistration({ id: e.id!, title: e.title! })}>Registration</button>
            <button className={ghostBtn} onClick={() => setContent(e)}>Content</button>
            <button className={ghostBtn} onClick={() => open(e)}>Edit</button>
          </li>
        ))}
      </ul>
      {managing && (
        <Modal title="Event categories" onClose={() => setManaging(false)}>
          <ListCard table="event_categories" title="Categories" rows={categories.data} loading={categories.isLoading} />
        </Modal>
      )}
      {content && <EventContent id={content.id!} title={content.title!} published={content.status === 'published' && Date.parse(content.ends_at ?? '') > Date.now()} onClose={() => setContent(null)} />}
      {registration && <EventRegistration id={registration.id} title={registration.title} onClose={() => setRegistration(null)} />}
      {editing && <Editor event={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
