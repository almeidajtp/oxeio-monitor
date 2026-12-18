/** Vociem pilot wordmark — accent on the V, same style as the original logo */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`font-semibold tracking-tight ${className}`}>
      <span className="text-brand">V</span>ociem
    </span>
  );
}

export function BrandMark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`grid size-7 flex-none place-items-center rounded-md bg-white text-[11px] font-bold tracking-tight text-black ${className}`}
    >
      <span className="text-brand">V</span>
    </span>
  );
}
