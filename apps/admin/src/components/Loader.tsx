export function Loader({ text = 'Loading…' }: { text?: string }) {
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-16 text-center">
      <div className="flex gap-2" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-3 h-3 rounded-full bg-gold-gradient animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
        ))}
      </div>
      <p className="text-sm font-medium text-neutral-600">{text}</p>
    </div>
  );
}
