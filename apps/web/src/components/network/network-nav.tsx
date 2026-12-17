import Link from 'next/link';

export type NetworkNavItem = { href: string; label: string };
export type NetworkNavGroup = { id: string; label: string; items: NetworkNavItem[] };

/** Section navigation for the Business Network, grouped so sixteen links read as three short lists. Empty groups are dropped. */
export function NetworkNav({ label, groups }: { label: string; groups: NetworkNavGroup[] }) {
  const shown = groups.filter((group) => group.items.length > 0);
  return (
    <nav aria-label={label} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-network-nav="">
      {shown.map((group) => (
        <div key={group.id} role="group" aria-labelledby={`network-nav-${group.id}`} className="rounded-lg border border-neutral-200 bg-white p-3">
          <p id={`network-nav-${group.id}`} className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{group.label}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {group.items.map((item) => (
              <li key={`${item.href}-${item.label}`}>
                <Link
                  href={item.href}
                  className="inline-flex min-h-9 items-center rounded-full border border-neutral-200 px-3 text-sm text-neutral-800 hover:border-brand-500 hover:bg-brand-50/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
