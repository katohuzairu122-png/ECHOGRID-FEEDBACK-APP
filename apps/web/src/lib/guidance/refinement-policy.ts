/** HFR-09B/E: pure, presentation-only offer and resume policy. Server authorization stays authoritative; the audience is supplied by the server (classifyWorkspace), never inferred from a route. */
import { tutorialById, tutorialForPath, tutorialRevision } from './registry';
export interface OfferContext {
  pathname: string; eligible: readonly string[]; audience: 'management'|'cashier'|'customer'|'unavailable';
  hydrated: boolean; suggestions: boolean; activationOpen: boolean; active: boolean; operationalBusy: boolean;
  offered: readonly string[]; status: (id:string, revision:string)=>string;
}
/** Presentation only. Server authorization remains authoritative. */
export function automaticOffer(c: OfferContext): string | null {
  if (!c.hydrated || !c.suggestions || c.activationOpen || c.active || c.operationalBusy || c.audience === 'cashier' || c.audience === 'unavailable') return null;
  const t = tutorialForPath(c.pathname,c.eligible);
  return t && t.audience.includes(c.audience) && !c.offered.includes(t.id) && c.status(t.id,tutorialRevision(t)) === 'new' ? t.id : null;
}
export function resumeStep(id:string, eligible:readonly string[], record:{revision:string;step:number;status:string}|undefined): number|null {
  const t=tutorialById(id);
  if (!t || !eligible.includes(id)) return null;
  return record?.revision===tutorialRevision(t) && record.status==='in_progress' && Number.isInteger(record.step) && record.step>=0 && record.step<t.steps.length ? record.step : 0;
}
