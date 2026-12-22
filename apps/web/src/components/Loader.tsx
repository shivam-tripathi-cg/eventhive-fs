export function Loader({ text }: { text: string }) {
  return (
    <div className="flex-1 flex items-center justify-center p-10" role="status">
      <p className="text-sm text-neutral-500">{text}</p>
    </div>
  );
}
