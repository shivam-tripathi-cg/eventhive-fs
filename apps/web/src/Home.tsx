import { usePublicSettings } from './settings';

export function Home() {
  const q = usePublicSettings();
  const s = q.data;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="px-6 py-4 border-b border-line bg-white/80 backdrop-blur">
        <div className="max-w-6xl mx-auto flex items-center gap-2.5">
          {s?.logo_url ? (
            <img src={s.logo_url} alt={s.brand_name} className="h-9 w-auto" />
          ) : (
            <span className="w-9 h-9 rounded-xl bg-gold-gradient shadow-gold-glow flex items-center justify-center font-serif font-bold text-white text-lg">
              {(s?.brand_name ?? 'E').slice(0, 1)}
            </span>
          )}
          <span className="font-serif font-bold text-xl">{s?.brand_name ?? 'EventHive'}</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 text-center">
        <div>
          {q.isLoading && <p className="text-sm text-neutral-500">Loading…</p>}
          {q.error && <p role="alert" className="text-sm text-rose-700">Could not load the site. Please refresh.</p>}
          {s && (
            <>
              <h1 className="font-serif text-5xl sm:text-6xl font-bold tracking-tight">{s.brand_name}</h1>
              {s.tagline && <p className="mt-4 font-serif italic text-xl sm:text-2xl text-gold-900">{s.tagline}</p>}
              {s.university_name && <p className="mt-6 text-sm text-neutral-500">{s.university_name}</p>}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
