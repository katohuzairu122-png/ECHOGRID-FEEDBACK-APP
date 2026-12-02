/** CONT-08: web-side model and helpers for the visual automation builder. Validation authority is the API (/automation); this only shapes input and never decides what is allowed. */
export const TRIGGERS = [
  'customer_enrolled', 'first_purchase', 'qualifying_purchase', 'reward_earned', 'reward_redeemed', 'tier_changed',
  'birthday_approaching', 'customer_inactive', 'segment_changed', 'feedback_submitted', 'referral_qualified', 'scheduled_event',
] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const CHANNELS = ['in_app', 'push', 'email', 'sms', 'whatsapp'] as const;
export const MAX_STEPS = 12;

/** Each kind maps to exactly one API step shape. `param` and `param2` are text while editing; `toDefinition` converts them. */
export const STEP_KINDS = [
  'segment_is', 'tier_is', 'branch_is', 'programme_is', 'purchase_amount_at_least', 'days_since_last_purchase_at_least', 'consent_granted',
  'delay', 'send_message', 'grant_bonus_points', 'grant_bonus_stamps', 'issue_reward', 'add_tag', 'remove_tag',
] as const;
export type StepKind = (typeof STEP_KINDS)[number];

export type ParamType = 'text' | 'whole' | 'amount' | 'channel';
export const KIND_META: Record<StepKind, { group: 'condition' | 'delay' | 'action'; param: ParamType; param2?: 'text' }> = {
  segment_is: { group: 'condition', param: 'text' },
  tier_is: { group: 'condition', param: 'text' },
  branch_is: { group: 'condition', param: 'text' },
  programme_is: { group: 'condition', param: 'text' },
  purchase_amount_at_least: { group: 'condition', param: 'amount' },
  days_since_last_purchase_at_least: { group: 'condition', param: 'whole' },
  consent_granted: { group: 'condition', param: 'channel' },
  delay: { group: 'delay', param: 'whole' },
  send_message: { group: 'action', param: 'channel', param2: 'text' },
  grant_bonus_points: { group: 'action', param: 'whole' },
  grant_bonus_stamps: { group: 'action', param: 'whole' },
  issue_reward: { group: 'action', param: 'text' },
  add_tag: { group: 'action', param: 'text' },
  remove_tag: { group: 'action', param: 'text' },
};

export interface BuilderStep { id: string; kind: StepKind; param: string; param2: string }
export interface BuilderModel { trigger: Trigger; maxRunsPerCustomer: string; steps: BuilderStep[] }

export const emptyModel = (): BuilderModel => ({ trigger: 'customer_enrolled', maxRunsPerCustomer: '1', steps: [] });

const nextId = (steps: readonly BuilderStep[]): string => {
  const used = new Set(steps.map((s) => s.id));
  for (let i = 1; i <= MAX_STEPS + 1; i += 1) if (!used.has(`s${i}`)) return `s${i}`;
  return `s${steps.length + 1}`;
};
const defaultParam = (kind: StepKind): string => (KIND_META[kind].param === 'channel' ? 'in_app' : '');

/** Adds a step at the end; refuses past the API's step limit. */
export function addStep(steps: readonly BuilderStep[], kind: StepKind): BuilderStep[] {
  if (steps.length >= MAX_STEPS) return [...steps];
  return [...steps, { id: nextId(steps), kind, param: defaultParam(kind), param2: '' }];
}
export function removeStep(steps: readonly BuilderStep[], id: string): BuilderStep[] {
  return steps.filter((s) => s.id !== id);
}
export function moveStep(steps: readonly BuilderStep[], id: string, direction: -1 | 1): BuilderStep[] {
  const i = steps.findIndex((s) => s.id === id);
  const j = i + direction;
  if (i < 0 || j < 0 || j >= steps.length) return [...steps];
  const copy = [...steps];
  [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  return copy;
}
export function updateStep(steps: readonly BuilderStep[], id: string, patch: Partial<Pick<BuilderStep, 'param' | 'param2'>>): BuilderStep[] {
  return steps.map((s) => (s.id === id ? { ...s, ...patch } : s));
}

const whole = (text: string): number => (/^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);

/** The API definition for the editor state. Values that do not parse are sent as-is (NaN becomes null) so the API rejects them; nothing is silently corrected. */
export function toDefinition(model: BuilderModel): Record<string, unknown> {
  const steps = model.steps.map((s) => {
    const p = s.param.trim();
    const n = whole(p);
    const num = Number.isNaN(n) ? null : n;
    switch (s.kind) {
      case 'segment_is': return { id: s.id, type: 'condition', check: 'segment_is', segment: p };
      case 'tier_is': return { id: s.id, type: 'condition', check: 'tier_is', tierId: p };
      case 'branch_is': return { id: s.id, type: 'condition', check: 'branch_is', branchId: p };
      case 'programme_is': return { id: s.id, type: 'condition', check: 'programme_is', programmeId: p };
      case 'purchase_amount_at_least': return { id: s.id, type: 'condition', check: 'purchase_amount_at_least', amount: p };
      case 'days_since_last_purchase_at_least': return { id: s.id, type: 'condition', check: 'days_since_last_purchase_at_least', days: num };
      case 'consent_granted': return { id: s.id, type: 'condition', check: 'consent_granted', channel: p };
      case 'delay': return { id: s.id, type: 'delay', minutes: num };
      case 'send_message': return { id: s.id, type: 'action', action: 'send_message', channel: p, templateId: s.param2.trim() };
      case 'grant_bonus_points': return { id: s.id, type: 'action', action: 'grant_bonus_points', points: num };
      case 'grant_bonus_stamps': return { id: s.id, type: 'action', action: 'grant_bonus_stamps', stamps: num };
      case 'issue_reward': return { id: s.id, type: 'action', action: 'issue_reward', rewardId: p };
      case 'add_tag': return { id: s.id, type: 'action', action: 'add_tag', tag: p };
      case 'remove_tag': return { id: s.id, type: 'action', action: 'remove_tag', tag: p };
    }
  });
  const runs = whole(model.maxRunsPerCustomer);
  return { version: 1, trigger: model.trigger, maxRunsPerCustomer: Number.isNaN(runs) ? null : runs, steps };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Reads a stored definition back into editor state, skipping anything unexpected. */
export function fromDefinition(def: Record<string, unknown> | undefined): BuilderModel {
  if (!def) return emptyModel();
  const trigger = (TRIGGERS as readonly string[]).includes(String(def.trigger)) ? (def.trigger as Trigger) : emptyModel().trigger;
  const raw = Array.isArray(def.steps) ? (def.steps as Record<string, unknown>[]) : [];
  const steps: BuilderStep[] = [];
  for (const s of raw.slice(0, MAX_STEPS)) {
    let kind: StepKind | undefined;
    let param = '';
    let param2 = '';
    if (s.type === 'delay') { kind = 'delay'; param = str(s.minutes); }
    else if (s.type === 'condition') {
      kind = s.check as StepKind;
      param = str(s.segment ?? s.tierId ?? s.branchId ?? s.programmeId ?? s.amount ?? s.days ?? s.channel);
    } else if (s.type === 'action') {
      kind = s.action as StepKind;
      param = str(s.channel ?? s.points ?? s.stamps ?? s.rewardId ?? s.tag);
      param2 = str(s.templateId);
    }
    if (kind && (STEP_KINDS as readonly string[]).includes(kind) && typeof s.id === 'string') steps.push({ id: s.id, kind, param, param2 });
  }
  return { trigger, maxRunsPerCustomer: str(def.maxRunsPerCustomer) || '1', steps };
}

export interface WorkflowDto { id: string; name: string; trigger: string; status: 'draft' | 'enabled' | 'paused' | 'archived'; definition: Record<string, unknown>; createdAt: string }
export interface RunDto { id: string; workflowId: string; status: 'waiting' | 'completed' | 'stopped' | 'failed' | 'cancelled'; stepIndex: number; attempts: number; nextRunAt: string | null; startedAt: string; finishedAt: string | null }

/** True when a definition contains a message step. Messages are NOT delivered in this version, so the screen says so. */
export const hasMessageStep = (model: BuilderModel): boolean => model.steps.some((s) => s.kind === 'send_message');
