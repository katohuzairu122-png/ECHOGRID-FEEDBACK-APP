/**
 * MEDIA-FINAL-01A (MEDIA-D1/D2): the one business mark used by Community posts, the publishing identity card and the business notices. A business shows its
 * authoritative logo when one is available; otherwise a consistent initials fallback (never an invented picture). The verified badge is rendered only from
 * a server-reported verified status; this component never decides it.
 */
export const initialsOf = (name: string): string =>
  [...name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0] ?? '').join('')].slice(0, 2).join('').toUpperCase();

export function BusinessAvatar({ name, logoUrl, size = 36, alt }: { name: string; logoUrl?: string | null; size?: number; alt: string }) {
  return (
    <span className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-white" style={{ width: size, height: size }} data-testid="business-avatar" data-fallback={logoUrl ? 'false' : 'true'}>
      {logoUrl ? (
        <img src={logoUrl} alt={alt} className="h-full w-full object-contain" />
      ) : (
        <span className="text-xs font-semibold text-neutral-700" aria-hidden="true">{initialsOf(name)}</span>
      )}
    </span>
  );
}

export function VerifiedBadge({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800" data-testid="verified-badge" title={hint}>
      <span aria-hidden="true">✓</span>{label}
    </span>
  );
}
