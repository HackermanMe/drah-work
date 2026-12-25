export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path d="M10.5 16 21 9.5M10.5 16 21 22.5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="round" opacity=".6" />
      <circle cx="9.5" cy="16" r="4" className="fill-primary-foreground" /><circle cx="22.5" cy="9" r="3.2" className="fill-primary-foreground" /><circle cx="22.5" cy="23" r="3.2" className="fill-primary-foreground" />
    </svg>
  );
}
