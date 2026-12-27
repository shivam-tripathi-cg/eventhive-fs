import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Heart, MapPin } from 'lucide-react';
import { supabase } from '../supabase';
import { useSession } from '../session';

const COLS = 'id, slug, title, tagline, summary, category_id, starts_at, ends_at, venue, address, map_url, card_image_url, banner_url, organizer, key_features, featured_headline';
const ist = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '');
const https = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://');
const chip = (on: boolean) => `px-3.5 py-1.5 rounded-full text-xs font-bold border ${on ? 'bg-gold-gradient text-white border-transparent' : 'border-line bg-white'}`;

export function useEvents() {
  return useQuery({
    queryKey: ['public-events'],
    queryFn: async () => {
      const events = await supabase.from('events').select(COLS).eq('status', 'published').order('starts_at');
      if (events.error) throw events.error;
      const cats = await supabase.from('event_categories').select('id, name').order('sort');
      if (cats.error) throw cats.error;
      const setting = await supabase.from('site_settings').select('value').eq('key', 'featured_event_id').maybeSingle();
      return { events: events.data, categories: cats.data.filter((c) => events.data.some((e) => e.category_id === c.id)), featured: events.data.find((e) => e.id === setting.data?.value && Date.parse(e.ends_at ?? '') > Date.now()) };
    },
  });
}
type EventRow = NonNullable<ReturnType<typeof useEvents>['data']>['events'][number];

function useWishlist() {
  const { status, profile } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const key = ['wishlist', profile?.email];
  const list = useQuery({
    queryKey: key,
    enabled: !!profile,
    queryFn: async () => {
      const { data, error } = await supabase.from('wishlist').select('event_id');
      if (error) throw error;
      return data.map((r) => r.event_id);
    },
  });
  const saved = profile ? list.data ?? [] : [];
  const busy = useRef(false);
  const toggle = async (id: string) => {
    // A second click while the first is still saving is ignored.
    if (busy.current || status === 'loading') return;
    if (status === 'out') return void navigate({ to: '/login' });
    busy.current = true;
    const { error } = saved.includes(id) ? await supabase.from('wishlist').delete().eq('event_id', id) : await supabase.from('wishlist').insert({ event_id: id });
    // 23505 = already saved, which is what was asked for.
    if (error && error.code !== '23505') window.alert('Could not update your saved events. Please try again.');
    await qc.invalidateQueries({ queryKey: key });
    busy.current = false;
  };
  return { saved, toggle };
}

export function EventCard({ e }: { e: EventRow }) {
  const { saved, toggle } = useWishlist();
  const on = saved.includes(e.id);
  const [open, setOpen] = useState(false);
  return (
    <article className="relative rounded-3xl border border-line bg-white overflow-hidden shadow-sm hover:shadow-xl transition-all text-left">
      <button onClick={() => void toggle(e.id)} aria-label={on ? 'Remove from saved' : 'Save event'} aria-pressed={on} className="absolute right-3 top-3 w-9 h-9 rounded-full bg-white/90 flex items-center justify-center">
        <Heart className={`w-4 h-4 ${on ? 'fill-rose-500 text-rose-500' : ''}`} />
      </button>
      <button type="button" onClick={() => setOpen(true)} className="block w-full text-left">
        {e.card_image_url ? <img src={e.card_image_url} alt="" loading="lazy" className="h-44 w-full object-cover" /> : <div className="h-44 bg-gold-gradient" />}
        <div className="p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gold-700">{Date.parse(e.ends_at ?? '') < Date.now() ? 'Concluded' : ist(e.starts_at)}</p>
          <h3 className="font-serif text-lg font-bold">{e.title}</h3>
          <p className="text-xs text-neutral-500 flex items-center gap-1"><MapPin className="w-3 h-3" />{e.venue}</p>
        </div>
      </button>
      {open && (
        <dialog ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={() => setOpen(false)} className="m-auto w-[min(92vw,32rem)] rounded-3xl p-0 backdrop:bg-black/50">
          {e.banner_url && <img src={e.banner_url} alt="" className="w-full max-h-56 object-cover" />}
          <div className="p-5 space-y-2">
            <h2 className="font-serif text-2xl font-bold">{e.title}</h2>
            <p className="text-sm font-semibold">{ist(e.starts_at)} IST · {e.venue}</p>
            <p className="text-sm text-neutral-600">{e.summary}</p>
            <div className="flex gap-2 pt-2">
              <Link to="/events/$slug" params={{ slug: e.slug }} className="px-4 py-2 rounded-full bg-gold-gradient text-white text-sm font-bold">Full details</Link>
              <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-full border border-line text-sm font-bold">Close</button>
            </div>
          </div>
        </dialog>
      )}
    </article>
  );
}

export function ExplorePage() {
  const q = useEvents();
  const { saved } = useWishlist();
  const [text, setText] = useState('');
  const [cat, setCat] = useState('');
  const list = (q.data?.events ?? []).filter((e) => (cat === 'saved' ? saved.includes(e.id) : !cat || e.category_id === cat)
    && `${e.title} ${e.venue} ${e.summary}`.toLowerCase().includes(text.trim().toLowerCase()));
  // Coming events first (soonest on top), then concluded ones (latest on top).
  const ended = (e: EventRow) => Date.parse(e.ends_at ?? '') < Date.now();
  list.sort((a, b) => Number(ended(a)) - Number(ended(b))
    || (Date.parse(a.starts_at ?? '') - Date.parse(b.starts_at ?? '')) * (ended(a) ? -1 : 1));
  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-8 space-y-4">
      <h1 className="font-serif text-4xl font-bold">Explore events</h1>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search events" aria-label="Search events" className="w-full rounded-full border border-line px-5 py-3 text-sm" />
      <div className="flex flex-wrap gap-2">
        {[{ id: '', name: 'All' }, ...(q.data?.categories ?? []), { id: 'saved', name: 'Saved' }].map((c) => <button key={c.id} onClick={() => setCat(c.id)} className={chip(cat === c.id)}>{c.name}</button>)}
      </div>
      {q.isLoading && <p className="text-sm text-neutral-500">Loading…</p>}
      {q.error && <p role="alert" className="text-sm text-rose-700">Could not load events. Please refresh.</p>}
      {q.data && list.length === 0 && <p className="text-sm text-neutral-500">No events found.</p>}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((e) => <EventCard key={e.id} e={e} />)}</div>
    </div>
  );
}

export function EventPage() {
  const { slug } = useParams({ strict: false });
  const q = useEvents();
  const e = q.data?.events.find((x) => x.slug === slug);
  const content = useQuery({
    queryKey: ['event-content', e?.id],
    enabled: !!e,
    queryFn: async () => {
      const [s, p, m] = await Promise.all([
        supabase.from('event_sections').select('*').eq('event_id', e!.id).order('sort'),
        supabase.from('event_people').select('*').eq('event_id', e!.id).order('sort'),
        supabase.from('event_media').select('*').eq('event_id', e!.id).order('sort'),
      ]);
      if (s.error || p.error || m.error) throw s.error ?? p.error ?? m.error;
      return { sections: s.data, people: p.data, media: m.data };
    },
  });
  if (!e) return <p className="p-10 text-center text-sm text-neutral-500">{q.isLoading ? 'Loading…' : q.error ? 'Could not load the event. Please refresh.' : 'Event not found.'}</p>;
  return (
    <div className="w-full max-w-3xl mx-auto px-4 py-6 space-y-6">
      {e.banner_url && <img src={e.banner_url} alt="" className="w-full rounded-3xl object-cover max-h-80" />}
      <header className="space-y-1">
        <h1 className="font-serif text-4xl font-bold">{e.title}</h1>
        {e.tagline && <p className="font-serif italic text-gold-900">{e.tagline}</p>}
        <p className="text-sm font-semibold">{ist(e.starts_at)} to {ist(e.ends_at)} IST</p>
        <p className="text-sm text-neutral-600">{[e.venue, e.address, e.organizer].filter(Boolean).join(' · ')} {https(e.map_url) && <a href={e.map_url} target="_blank" rel="noreferrer" className="text-gold-700 font-semibold">Map</a>}</p>
      </header>
      <p>{e.summary}</p>
      {content.error && <p role="alert" className="text-sm text-rose-700">Some details could not load.</p>}
      {content.data?.sections.map((s) => (
        <section key={s.id} className="space-y-1">
          <h2 className="font-serif text-2xl font-bold capitalize">{s.title || s.kind}</h2>
          {s.body && <p className="whitespace-pre-line text-sm">{s.body}</p>}
          <ul className="space-y-1 text-sm">
            {(Array.isArray(s.items) ? s.items : []).map((item, n) => {
              if (typeof item === 'string') return <li key={n}>• {item}</li>;
              const i = item as Record<string, string>;
              return <li key={n}><strong>{[i.time, i.title, i.q].filter(Boolean).join(' · ') || (https(i.link) ? <a href={i.link} target="_blank" rel="noreferrer">{i.name}</a> : i.name)}</strong> {i.desc ?? i.a}{https(i.logo_url) && <img src={i.logo_url} alt="" className="h-8 inline ml-2" />}</li>;
            })}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap gap-4">
        {content.data?.people.map((p) => (
          <div key={p.id} className="text-center text-xs w-24">
            {https(p.photo_url) && <img src={p.photo_url} alt="" className="w-20 h-20 mx-auto rounded-full object-cover" />}
            <p className="font-bold">{p.name}</p><p className="text-neutral-500">{p.role}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {content.data?.media.map((m) => m.kind === 'youtube'
          ? <a key={m.id} href={m.url} target="_blank" rel="noreferrer" className="rounded-2xl border border-line p-4 text-sm font-semibold">▶ {m.caption || 'Watch video'}</a>
          : <img key={m.id} src={m.url} alt={m.caption ?? ''} loading="lazy" className="rounded-2xl w-full h-48 object-cover" />)}
      </div>
    </div>
  );
}
