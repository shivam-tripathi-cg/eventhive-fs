import { Link } from '@tanstack/react-router';
import { usePublicSettings } from './settings';
import { EventCard, useEvents } from './pages/Events';

export function Home() {
  const q = usePublicSettings();
  const s = q.data;
  const events = useEvents().data;
  const featured = events?.featured;
  const upcoming = events?.events.filter((e) => Date.parse(e.ends_at ?? '') >= Date.now()).slice(0, 6) ?? [];

  return (
    <div className="w-full max-w-6xl mx-auto px-4 py-12 space-y-10 text-center">
      {q.isLoading && <p className="text-sm text-neutral-500">Loading…</p>}
      {q.error && <p role="alert" className="text-sm text-rose-700">Could not load the site. Please refresh.</p>}
      {s && (
        <div>
          <h1 className="font-serif text-5xl sm:text-6xl font-bold tracking-tight">{s.brand_name}</h1>
          {s.tagline && <p className="mt-4 font-serif italic text-xl sm:text-2xl text-gold-900">{s.tagline}</p>}
          <Link to="/explore" className="inline-block mt-6 px-6 py-3 rounded-full bg-gold-gradient text-white font-bold text-sm shadow-gold-glow">Explore events</Link>
        </div>
      )}
      {s && s.steps.length > 0 && (
        <ol className="grid gap-4 sm:grid-cols-3 text-left">
          {s.steps.map((step, n) => {
            const [title, ...rest] = step.split('|');
            return (
              <li key={n} className="rounded-3xl border border-line bg-white p-5 shadow-sm">
                <span className="w-9 h-9 rounded-xl bg-gold-gradient text-white font-serif font-bold flex items-center justify-center">{n + 1}</span>
                <h2 className="mt-3 font-serif text-lg font-bold">{title?.trim()}</h2>
                <p className="text-sm text-neutral-500">{rest.join('|').trim()}</p>
              </li>
            );
          })}
        </ol>
      )}
      {featured && (
        <Link to="/events/$slug" params={{ slug: featured.slug }} className="block rounded-3xl border border-line overflow-hidden text-left shadow-xl">
          {featured.banner_url && <img src={featured.banner_url} alt="" className="w-full max-h-96 object-cover" />}
          <div className="p-6">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gold-700">Trending now</p>
            <h2 className="font-serif text-3xl font-bold">{featured.title}</h2>
            <p className="text-sm text-neutral-600">{featured.featured_headline ?? featured.summary}</p>
            <ul className="mt-2 flex flex-wrap gap-2">{featured.key_features.map((f) => <li key={f} className="text-xs rounded-full border border-line px-3 py-1">{f}</li>)}</ul>
          </div>
        </Link>
      )}
      {upcoming.length > 0 && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{upcoming.map((e) => <EventCard key={e.id} e={e} />)}</div>}
    </div>
  );
}
