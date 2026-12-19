import { ResponsiveNav } from '@/components/ds/responsive-nav';

export interface WorkspaceTab { id: string; label: string }

/**
 * ADMIN-UX-01H / GLOBAL-UX-02D: deep-linkable tabs (`?tab=<id>`), rendered by the shared ResponsiveNav (a dropdown on a phone, tabs from 640 px).
 * Presentation only: the content of a tab keeps its own server-side authorization.
 */
export function WorkspaceTabs({ label, tabs, current, hrefFor }: { label: string; tabs: WorkspaceTab[]; current: string; hrefFor: (id: string) => string }) {
  return <div data-testid="workspace-tabs"><ResponsiveNav label={label} items={tabs.map((t) => ({ href: hrefFor(t.id), label: t.label, current: t.id === current }))} /></div>;
}

/** The tab named by the query, or the first one when it is missing or unknown. */
export function resolveTab<T extends string>(requested: string | undefined, ids: readonly T[]): T {
  return ids.find((id) => id === requested) ?? ids[0]!;
}
