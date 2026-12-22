import { usePublicSettings } from './settings';

export function Home() {
  const q = usePublicSettings();
  const s = q.data;

  return (
    <div className="flex-1 flex items-center justify-center px-6 text-center py-16">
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
    </div>
  );
}
