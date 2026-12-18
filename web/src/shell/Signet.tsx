/** Logo mark: gauge circle with crosshair (like the favicon), colours from tokens. */
export function Signet({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="7" fill="var(--cc-bg-2)" stroke="var(--cc-line-2)" />
      <circle cx="16" cy="16" r="8.5" fill="none" stroke="var(--cc-accent)" strokeWidth="1.6" />
      <path d="M16 4.5v5M16 22.5v5M4.5 16h5M22.5 16h5" stroke="var(--cc-accent)" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.2" fill="var(--cc-text-1)" />
    </svg>
  );
}
