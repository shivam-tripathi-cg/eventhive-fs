export function Loader({ text = 'Loading…', compact = false }: { text?: string; compact?: boolean }) {
  return (
    <div role="status" className={`flex flex-col items-center justify-center gap-3 text-center ${compact ? 'py-6' : 'py-16'}`}>
      <div className="flex gap-2" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="w-3 h-3 rounded-full bg-gold-gradient animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
        ))}
      </div>
      <p className="text-sm font-medium text-neutral-600">{text}</p>
    </div>
  );
}
