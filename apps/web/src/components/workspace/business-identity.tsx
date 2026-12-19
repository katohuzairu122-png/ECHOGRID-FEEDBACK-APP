/**
 * GLOBAL-UX-02 (OD-02 A): the compact identity block of the business toolbar. The business name takes the remaining width and is cut with an
 * ellipsis visually; the full value stays available as the tooltip and to assistive technology (it is real text, not an image).
 */
export function BusinessIdentity({ name, caption }: { name: string; caption?: string | undefined }) {
  return (
    <div className="min-w-0 flex-1 leading-tight" data-testid="business-identity">
      <p className="truncate text-sm font-semibold" title={name}>{name}</p>
      {caption && <p className="truncate text-xs opacity-70">{caption}</p>}
    </div>
  );
}
