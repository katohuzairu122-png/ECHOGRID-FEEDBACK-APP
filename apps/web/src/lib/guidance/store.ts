'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { GUIDANCE_VERSION } from './registry';

/**
 * UGS-01A: guidance preferences, kept in this browser under an opaque scope the server derives from the signed-in account, business or
 * membership context (lib/guidance/scope.ts). Nothing here is evidence that an operational requirement is met: activation completion is
 * always re-read from the backend. Activation, tutorial progress, completion and dismissal are separate records, so restarting a tutorial
 * never touches activation and closing the activation guide never completes a tutorial.
 */
export type TutorialStatus = 'in_progress' | 'completed' | 'dismissed';
export interface TutorialRecord { status: TutorialStatus; step: number; revision: string }
export interface GuidanceState {
  version: number;
  /** `complete` is only the last backend state a page observed, used to decide whether to show a resume link; the guide re-reads the backend. */
  activation: { paused: boolean; lastStep: number; complete: boolean };
  tutorials: Record<string, TutorialRecord>;
  /** Automatic suggestions on first visit; the user can switch them off in Help & Tutorials. */
  suggestions: boolean;
  /** Tutorials already suggested once; a suggestion is never repeated. */
  offered: string[];
  /** A tour in progress, so it survives a refresh or a cross-page step. */
  active: { id: string; step: number } | null;
}

const PREFIX = 'tentaship:guidance:v2:';
const LEGACY_PAUSED = 'tentaship:ugs:v1:paused:';
const EVENT = 'tentaship-guidance';

export function emptyGuidanceState(): GuidanceState {
  return { version: GUIDANCE_VERSION, activation: { paused: false, lastStep: 0, complete: false }, tutorials: {}, suggestions: true, offered: [], active: null };
}

const cache = new Map<string, { raw: string | null; legacy?: boolean; state: GuidanceState }>();

function sanitize(value: unknown): GuidanceState {
  const base = emptyGuidanceState();
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<GuidanceState>;
  const tutorials: Record<string, TutorialRecord> = {};
  if (v.tutorials && typeof v.tutorials === 'object') {
    for (const [id, record] of Object.entries(v.tutorials).slice(0, 100)) {
      if (record && ['in_progress', 'completed', 'dismissed'].includes(record.status) && Number.isInteger(record.step) && typeof record.revision === 'string') {
        tutorials[id] = { status: record.status, step: Math.max(0, Math.min(record.step, 50)), revision: record.revision };
      }
    }
  }
  return {
    version: GUIDANCE_VERSION,
    activation: {
      paused: v.activation?.paused === true,
      lastStep: Number.isInteger(v.activation?.lastStep) ? Math.max(0, Math.min(v.activation!.lastStep, 10)) : 0,
      complete: v.activation?.complete === true,
    },
    tutorials,
    suggestions: v.suggestions !== false,
    offered: Array.isArray(v.offered) ? v.offered.filter((id): id is string => typeof id === 'string').slice(0, 100) : [],
    active: v.active && typeof v.active.id === 'string' && Number.isInteger(v.active.step) ? { id: v.active.id, step: Math.max(0, v.active.step) } : null,
  };
}

export function readGuidance(scope: string): GuidanceState {
  let raw: string | null = null;
  let legacyPaused = false;
  try {
    raw = localStorage.getItem(PREFIX + scope);
    legacyPaused = raw === null && localStorage.getItem(LEGACY_PAUSED + scope) === '1';
  } catch { /* storage unavailable: defaults */ }
  const hit = cache.get(scope);
  if (hit && hit.raw === raw && Boolean(hit.legacy) === legacyPaused) return hit.state;
  let state: GuidanceState;
  try { state = sanitize(raw ? JSON.parse(raw) : null); } catch { state = emptyGuidanceState(); }
  if (legacyPaused) state = { ...state, activation: { ...state.activation, paused: true } };
  cache.set(scope, { raw, legacy: legacyPaused, state });
  return state;
}

export function writeGuidance(scope: string, update: (state: GuidanceState) => GuidanceState): void {
  const next = sanitize(update(readGuidance(scope)));
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(PREFIX + scope, raw);
    localStorage.removeItem(LEGACY_PAUSED + scope);
    cache.set(scope, { raw, state: next });
  } catch {
    // Storage unavailable (private mode, quota): keep this page's state only.
    cache.set(scope, { raw: null, state: next });
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: scope }));
}

export function subscribeGuidance(callback: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key.startsWith(PREFIX)) callback(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener(EVENT, callback);
  return () => { window.removeEventListener('storage', onStorage); window.removeEventListener(EVENT, callback); };
}

const SERVER_STATE = emptyGuidanceState();

/** Server render and hydration use defaults; the stored state applies after mount, so markup never mismatches. */
export function useGuidanceState(scope: string): [GuidanceState, (update: (state: GuidanceState) => GuidanceState) => void] {
  const state = useSyncExternalStore(subscribeGuidance, () => readGuidance(scope), () => SERVER_STATE);
  const update = useCallback((fn: (state: GuidanceState) => GuidanceState) => writeGuidance(scope, fn), [scope]);
  return [state, update];
}

/** Progress recorded for an older revision of a tutorial's steps counts as not started. */
export function tutorialStatus(state: GuidanceState, id: string, revision: string): TutorialStatus | 'new' {
  const record = state.tutorials[id];
  return record && record.revision === revision ? record.status : 'new';
}
