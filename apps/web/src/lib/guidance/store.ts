/**
 * UGS-01A: per-account guidance preferences and tutorial progress (NOT activation: that is derived from the backend). Kept in this browser, keyed by
 * the signed-in account, business and audience, so nothing crosses accounts or tenants and no completion is claimed from here. Every access is
 * guarded: private mode or blocked storage degrades to in-memory defaults.
 */
export type TutorialStatus = 'in_progress' | 'completed' | 'dismissed';

export interface TutorialProgress { version: number; status: TutorialStatus; step: number }

export interface GuidanceState {
  tutorials: Record<string, TutorialProgress>;
  suggestionsDisabled: boolean;
  /** Activation wizard: closed by the user (it resumes from the backend state on the next visit) and completion screen already shown. */
  wizardDismissed: boolean;
  completionShown: boolean;
  /** The wizard was shown while activation was incomplete, so a later completion earns the completion screen (an already-operational account never sees it). */
  wizardStarted: boolean;
}

export const EMPTY_GUIDANCE: GuidanceState = { tutorials: {}, suggestionsDisabled: false, wizardDismissed: false, completionShown: false, wizardStarted: false };

const KEY = 'ff.guidance.v1';
export const guidanceKey = (scope: string) => `${KEY}:${scope}`;

export function readGuidance(scope: string, storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): GuidanceState {
  try {
    const raw = storage?.getItem(guidanceKey(scope));
    if (!raw) return EMPTY_GUIDANCE;
    const parsed = JSON.parse(raw) as Partial<GuidanceState>;
    return {
      tutorials: parsed.tutorials && typeof parsed.tutorials === 'object' ? parsed.tutorials : {},
      suggestionsDisabled: parsed.suggestionsDisabled === true,
      wizardDismissed: parsed.wizardDismissed === true,
      completionShown: parsed.completionShown === true,
      wizardStarted: parsed.wizardStarted === true,
    };
  } catch {
    return EMPTY_GUIDANCE;
  }
}

export function writeGuidance(scope: string, state: GuidanceState, storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): void {
  try {
    storage?.setItem(guidanceKey(scope), JSON.stringify(state));
  } catch {
    /* storage unavailable: the in-memory state still works for this page view */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/** Progress counts only when it belongs to the current tutorial version. */
export function progressFor(state: GuidanceState, id: string, version: number): TutorialProgress | undefined {
  const found = state.tutorials[id];
  return found && found.version === version ? found : undefined;
}

export function withProgress(state: GuidanceState, id: string, progress: TutorialProgress): GuidanceState {
  return { ...state, tutorials: { ...state.tutorials, [id]: progress } };
}
