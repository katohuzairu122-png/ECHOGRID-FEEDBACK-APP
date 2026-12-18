/**
 * PCC-02/03: the Platform Control Console's single department registry. The ten departments are a presentation and authority-mapping layer over the
 * EXISTING platform routes and API services; nothing here grants access. Every workspace keeps its own server-side `requirePlatformRole` check, and this
 * registry only decides what to show a role (it mirrors, never widens, those checks; see docs/architecture/builds/TENTASHIP/PCC_01_CAPABILITY_MATRIX.md).
 */
export type PlatformRole = 'support' | 'billing' | 'admin';

export const DEPARTMENT_IDS = [
  'commandCentre', 'participants', 'network', 'publishing', 'commercial', 'governance', 'communications', 'access', 'systemOperations', 'configuration',
] as const;
export type DepartmentId = (typeof DEPARTMENT_IDS)[number];

/** `available` = a complete operator workspace exists; `limited` = a workspace exists but covers only part of the department's capability. */
export type WorkspaceStatus = 'available' | 'limited';

export interface PlatformWorkspace {
  href: string;
  /** Message key under `platform.nav` (existing) or `platform.console.workspaces` (prefixed `console:`). */
  label: string;
  icon: 'shield' | 'store' | 'users' | 'chat' | 'chart' | 'settings';
  roles: readonly PlatformRole[];
  status: WorkspaceStatus;
  /** An optional deployment control; the workspace is listed only when it reports enabled. */
  enabledWhen?: 'GOV_ENG_SUPPORT_WEB_ENABLED' | 'QUALITY_REPORTS_ENABLED' | 'TRANSLATION_GOVERNANCE_ENABLED';
}

const ALL: readonly PlatformRole[] = ['support', 'billing', 'admin'];
const SUPPORT_UP: readonly PlatformRole[] = ['support', 'admin'];
const ADMIN: readonly PlatformRole[] = ['admin'];
const BILLING_UP: readonly PlatformRole[] = ['billing', 'admin'];

export const DEPARTMENTS: Record<DepartmentId, readonly PlatformWorkspace[]> = {
  commandCentre: [{ href: '/platform', label: 'brand', icon: 'shield', roles: ALL, status: 'limited' }],
  participants: [
    { href: '/platform/businesses', label: 'directory', icon: 'store', roles: ALL, status: 'available' },
    { href: '/platform/customers', label: 'customers', icon: 'users', roles: SUPPORT_UP, status: 'available' },
    { href: '/platform/customers/reports', label: 'console:accountReports', icon: 'shield', roles: ADMIN, status: 'available' },
    { href: '/platform/customers/appeals', label: 'console:sanctionAppeals', icon: 'shield', roles: ADMIN, status: 'available' },
    { href: '/platform/business-verifications', label: 'verification', icon: 'shield', roles: ADMIN, status: 'available' },
  ],
  network: [
    { href: '/platform/business-network', label: 'businessNetwork', icon: 'users', roles: SUPPORT_UP, status: 'available' },
    { href: '/platform/tentaship', label: 'console:shuffle', icon: 'chart', roles: ADMIN, status: 'limited' },
    { href: '/platform/loyalty', label: 'console:loyalty', icon: 'chart', roles: ALL, status: 'limited' },
  ],
  publishing: [
    { href: '/platform/network-moderation', label: 'networkModeration', icon: 'shield', roles: ADMIN, status: 'available' },
    { href: '/platform/publishing', label: 'console:publishing', icon: 'chart', roles: ADMIN, status: 'limited' },
  ],
  commercial: [
    { href: '/platform/billing', label: 'billing', icon: 'settings', roles: ALL, status: 'available' },
    { href: '/platform/commercial', label: 'console:commercial', icon: 'chart', roles: BILLING_UP, status: 'limited' },
  ],
  governance: [
    { href: '/platform/legal', label: 'legalAdmin', icon: 'shield', roles: ADMIN, status: 'limited' },
    { href: '/platform/enforcement', label: 'console:enforcement', icon: 'chart', roles: ADMIN, status: 'limited' },
  ],
  communications: [
    { href: '/platform/support', label: 'console:support', icon: 'chat', roles: ADMIN, status: 'limited', enabledWhen: 'GOV_ENG_SUPPORT_WEB_ENABLED' },
    { href: '/platform/communications', label: 'console:communications', icon: 'chart', roles: ADMIN, status: 'limited' },
    { href: '/platform/quality', label: 'console:quality', icon: 'chat', roles: SUPPORT_UP, status: 'available', enabledWhen: 'QUALITY_REPORTS_ENABLED' },
    { href: '/platform/translation', label: 'console:translation', icon: 'settings', roles: SUPPORT_UP, status: 'available', enabledWhen: 'TRANSLATION_GOVERNANCE_ENABLED' },
  ],
  access: [
    { href: '/platform/audit-log', label: 'auditLog', icon: 'chart', roles: ALL, status: 'limited' },
    { href: '/platform/access', label: 'console:access', icon: 'shield', roles: ADMIN, status: 'limited' },
    { href: '/platform/staff', label: 'console:staff', icon: 'shield', roles: ADMIN, status: 'limited' },
  ],
  systemOperations: [{ href: '/platform/operations', label: 'console:operations', icon: 'chart', roles: ADMIN, status: 'limited' }],
  configuration: [{ href: '/platform/configuration', label: 'console:configuration', icon: 'settings', roles: ADMIN, status: 'limited' }],
};

export type ConsoleControls = Partial<Record<NonNullable<PlatformWorkspace['enabledWhen']>, boolean>>;

/** The workspaces of one department that a role may see right now. */
export function workspacesFor(department: DepartmentId, role: PlatformRole, controls: ConsoleControls = {}): PlatformWorkspace[] {
  return DEPARTMENTS[department].filter((w) => w.roles.includes(role) && (!w.enabledWhen || controls[w.enabledWhen] === true));
}

export function isDepartmentId(value: string): value is DepartmentId {
  return (DEPARTMENT_IDS as readonly string[]).includes(value);
}

/** The department that owns a pathname (longest matching workspace href wins), or null. `/platform` only owns itself. */
export function departmentOf(pathname: string): DepartmentId | null {
  let best: { id: DepartmentId; length: number } | null = null;
  for (const id of DEPARTMENT_IDS) {
    for (const w of DEPARTMENTS[id]) {
      const match = pathname === w.href || (w.href !== '/platform' && pathname.startsWith(`${w.href}/`));
      if (match && (!best || w.href.length > best.length)) best = { id, length: w.href.length };
    }
  }
  return best?.id ?? null;
}

export const departmentPath = (id: DepartmentId) => `/platform/departments/${id}`;
