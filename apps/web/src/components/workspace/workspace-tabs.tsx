import Link from 'next/link';

export interface WorkspaceTab { id: string; label: string }

/**
 * ADMIN-UX-01H: deep-linkable tabs. Each tab is a plain link carrying `?tab=<id>` (server rendered, so refresh, history and bookmarks keep the
 * selected tab). Presentation only: the content of a tab keeps its own server-side authorization.
 */
export function WorkspaceTabs({ label, tabs, current, hrefFor }: { label: string; tabs: WorkspaceTab[]; current: string; hrefFor: (id: string) => string }) {
  return (
    <nav aria-label={label} className="-mx-1 overflow-x-auto" data-testid="workspace-tabs">
      <ul className="flex min-w-max gap-1 border-b border-neutral-200 px-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link
              href={hrefFor(tab.id)}
              {...(tab.id === current ? { 'aria-current': 'page' as const } : {})}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium text-neutral-600 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-600 aria-[current=page]:border-brand-600 aria-[current=page]:text-neutral-900"
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The tab named by the query, or the first one when it is missing or unknown. */
export function resolveTab<T extends string>(requested: string | undefined, ids: readonly T[]): T {
  return ids.find((id) => id === requested) ?? ids[0]!;
}
