export function Brand({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-9 h-9 rounded-xl bg-gold-gradient shadow-gold-glow flex items-center justify-center font-serif font-bold text-white text-lg">E</span>
      <div className="leading-tight">
        <div className={`font-serif font-bold text-lg ${light ? 'text-white' : 'text-ink'}`}>EventHive</div>
        <div className="text-[11px] font-semibold tracking-wider uppercase text-gold-500">Admin</div>
      </div>
    </div>
  );
}
