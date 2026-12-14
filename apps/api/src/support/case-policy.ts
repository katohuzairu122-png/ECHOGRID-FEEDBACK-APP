/** GOV-ENG-08 domain policy. Persistence and authenticated transport are separate gates.
 * No tenant actor can access or mutate a direct platform complaint.
 */
export type CaseKind = 'technical' | 'business-complaint' | 'staff-complaint' | 'security';
export type CaseState = 'submitted' | 'triaged' | 'investigating' | 'resolved' | 'closed';
export type CaseRole = 'customer' | 'business' | 'support' | 'engineering' | 'independent-review' | 'security';
export type Actor = { id: string; role: CaseRole };
export type SupportCase = { id: string; reporter: Actor; kind: CaseKind; state: CaseState; assignee: string | null; traceId: string | null; revision: number };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function submitCase(reporter: Actor, kind: CaseKind, traceId: string | null): SupportCase {
  if (!['customer','business'].includes(reporter.role) || !reporter.id || !['technical','business-complaint','staff-complaint','security'].includes(kind) || (traceId !== null && !uuid.test(traceId))) throw new Error('invalid case');
  return { id: crypto.randomUUID(), reporter: { ...reporter }, kind, state: 'submitted', assignee: null, traceId, revision: 0 };
}
function reviewer(kind: CaseKind): CaseRole {
  switch (kind) {
    case 'technical': return 'engineering';
    case 'staff-complaint': return 'independent-review';
    case 'security': return 'security';
    case 'business-complaint': return 'support';
  }
}
export function canReadCase(c: SupportCase, actor: Actor): boolean {
  if (actor.id === c.reporter.id && actor.role === c.reporter.role) return true;
  if (actor.role === 'support' && c.kind !== 'staff-complaint' && c.kind !== 'security') return true;
  return actor.role === reviewer(c.kind) && actor.id === c.assignee;
}
export function advanceCase(c: SupportCase, actor: Actor, next: CaseState, expectedRevision: number, assignee?: string): SupportCase {
  if (expectedRevision !== c.revision || !actor.id || actor.id === c.reporter.id) throw new Error('denied');
  const triager = c.kind === 'staff-complaint' ? 'independent-review' : c.kind === 'security' ? 'security' : 'support';
  let assigned = c.assignee;
  if (c.state === 'submitted' && next === 'triaged' && actor.role === triager && assignee && assignee !== c.reporter.id) assigned = assignee;
  else if (c.state === 'triaged' && next === 'investigating' && actor.role === reviewer(c.kind) && actor.id === assigned) { /* Authorized transition preserves current assignment. */ }
  else if (c.state === 'investigating' && next === 'resolved' && actor.role === reviewer(c.kind) && actor.id === assigned) { /* Authorized transition preserves current assignment. */ }
  else if (c.state === 'resolved' && next === 'closed' && actor.role === triager && (triager === 'support' || actor.id === assigned)) { /* Authorized transition preserves current assignment. */ }
  else throw new Error('denied');
  return { ...c, state: next, assignee: assigned, revision: c.revision + 1 };
}
