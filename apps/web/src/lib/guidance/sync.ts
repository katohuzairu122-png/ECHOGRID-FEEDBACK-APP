'use client';

import { useEffect } from 'react';
import type { GuidanceProgressDto } from '@echo-grid-feedback/shared-types';
import { GUIDANCE_TUTORIAL_ID } from '@echo-grid-feedback/shared-types/src/guidance-constants';
import type { GuidanceProgress } from '@echo-grid-feedback/shared-types';
import { loadGuidanceProgressAction, saveGuidanceProgressAction } from '@/lib/actions/guidance-progress';
import { GUIDANCE_VERSION, type GuidanceWorkspace } from './registry';
import { emptyGuidanceState, readGuidance, subscribeGuidance, writeGuidance, type GuidanceState, type TutorialRecord } from './store';

/**
 * UGS-02: keeps the browser copy of guidance progress and the account's saved copy in step, so a person picks up on another device where
 * they left off. The browser copy stays the working copy (instant, works offline); the saved copy is updated in the background.
 *
 * Only durable progress travels: tutorial records, suggested tutorials, the suggestions switch and the paused setup guide. A tour in
 * progress on one device and the last activation state a page observed stay in that browser (activation is always re-read from the
 * programme records). Two devices merge rather than overwrite: completed beats skipped beats in progress, suggested tutorials are a union,
 * and the newest saved switches win unless this browser has changes it has not saved yet.
 *
 * Viewing pages writes nothing: a save happens only when a choice changes (a tutorial step, the paused guide, the suggestions switch). Which
 * pages have offered a tutorial travels with the next such save rather than causing one, and an account with nothing saved is not written
 * until the person has made a choice.
 */
const META = 'tentaship:guidance:sync:';
const RANK: Record<TutorialRecord['status'], number> = { in_progress: 1, dismissed: 2, completed: 3 };

interface SyncMeta { revision: number | null; dirty: boolean }

function readMeta(scope: string): SyncMeta {
  try {
    const raw = JSON.parse(localStorage.getItem(META + scope) ?? 'null') as Partial<SyncMeta> | null;
    return { revision: Number.isInteger(raw?.revision) && (raw!.revision as number) > 0 ? raw!.revision as number : null, dirty: raw?.dirty === true };
  } catch {
    return { revision: null, dirty: false };
  }
}
function writeMeta(scope: string, meta: SyncMeta) {
  try { localStorage.setItem(META + scope, JSON.stringify(meta)); } catch { /* storage unavailable */ }
}

/** The part of the browser copy that is saved to the account. */
export function toProgress(state: GuidanceState): GuidanceProgress {
  const tutorials: GuidanceProgress['tutorials'] = {};
  for (const [id, record] of Object.entries(state.tutorials)) if (GUIDANCE_TUTORIAL_ID.test(id) && /^[0-9]{1,4}\.[0-9]{1,4}$/.test(record.revision)) tutorials[id] = record;
  return {
    version: GUIDANCE_VERSION,
    activation: { paused: state.activation.paused, lastStep: state.activation.lastStep },
    tutorials,
    suggestions: state.suggestions,
    offered: [...new Set(state.offered.filter((id) => GUIDANCE_TUTORIAL_ID.test(id)))].slice(0, 100),
  };
}

function better(a: TutorialRecord | undefined, b: TutorialRecord | undefined): TutorialRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.revision !== b.revision) return a.revision > b.revision ? a : b;
  if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] > RANK[b.status] ? a : b;
  return a.step >= b.step ? a : b;
}

/** Merges the account's saved copy into the browser copy. `localWins` keeps this browser's switches when it has unsaved changes. */
export function mergeProgress(local: GuidanceState, remote: GuidanceProgress, localWins: boolean): GuidanceState {
  const tutorials: GuidanceState['tutorials'] = {};
  for (const id of new Set([...Object.keys(local.tutorials), ...Object.keys(remote.tutorials)])) {
    const record = better(local.tutorials[id], remote.tutorials[id]);
    if (record) tutorials[id] = record;
  }
  const scalars = localWins ? { paused: local.activation.paused, lastStep: local.activation.lastStep, suggestions: local.suggestions }
    : { paused: remote.activation.paused, lastStep: remote.activation.lastStep, suggestions: remote.suggestions };
  return {
    ...local,
    activation: { ...local.activation, paused: scalars.paused, lastStep: scalars.lastStep },
    tutorials,
    suggestions: scalars.suggestions,
    offered: [...new Set([...local.offered, ...remote.offered])].slice(0, 100),
  };
}

/** Order-insensitive comparison: two copies with the same progress are the same whatever order their keys arrived in. */
function canonical(p: GuidanceProgress): string {
  const tutorials = Object.keys(p.tutorials).sort().map((id) => [id, p.tutorials[id]!.status, p.tutorials[id]!.step, p.tutorials[id]!.revision]);
  return JSON.stringify([p.version, p.activation.paused, p.activation.lastStep, p.suggestions, [...p.offered].sort(), tutorials]);
}
/** Whether `a` holds a choice `b` lacks, ignoring which pages have offered a tutorial (that list rides along with the next choice). */
function changed(a: GuidanceProgress, b: GuidanceProgress) {
  return canonical({ ...a, offered: [] }) !== canonical({ ...b, offered: [] });
}

/**
 * Brings the account's saved copy into this browser. Returns whether this browser holds progress the account has not saved yet.
 * Safe to call before the page's own effects run (the provider seeds it during its first client render), so a guide paused on another
 * device does not open here first.
 */
export function applyRemoteProgress(scope: string, remote: GuidanceProgressDto): boolean {
  const meta = readMeta(scope);
  // A copy older than one this browser already holds (for example a page rendered before this browser's last save) changes nothing.
  if (remote.revision !== null && meta.revision !== null && remote.revision < meta.revision) return meta.dirty;
  if (remote.state && remote.revision !== null) {
    const remoteState = remote.state;
    writeGuidance(scope, (current) => mergeProgress(current, remoteState, meta.dirty));
    const dirty = meta.dirty || changed(toProgress(readGuidance(scope)), remoteState);
    writeMeta(scope, { revision: remote.revision, dirty });
    return dirty;
  }
  // Nothing usable saved yet for this account: save this browser's progress only once it holds a choice.
  const dirty = meta.dirty || changed(toProgress(readGuidance(scope)), toProgress(emptyGuidanceState()));
  writeMeta(scope, { revision: remote.revision, dirty });
  return dirty;
}

/** Background synchronization for one guidance scope; does nothing when `enabled` is false (for example while viewing as someone else). */
export function useGuidanceSync(scope: string, workspace: GuidanceWorkspace, enabled: boolean, seeded = false) {
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let ready = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let saving = false;
    let last = toProgress(readGuidance(scope));

    const save = async (attempt = 0): Promise<void> => {
      if (cancelled || saving) return;
      const progress = toProgress(readGuidance(scope));
      const meta = readMeta(scope);
      if (!meta.dirty && !changed(progress, last)) return;
      saving = true;
      try {
        const result = await saveGuidanceProgressAction(workspace, progress, meta.revision);
        if (cancelled || !result) return; // offline or signed out: stays dirty and is retried on the next change or visit
        if (result.saved) {
          last = progress;
          writeMeta(scope, { revision: result.revision, dirty: changed(toProgress(readGuidance(scope)), progress) });
        } else if (result.state && result.revision !== null && attempt < 2) {
          // Another device saved first: merge its copy, keep this browser's unsaved switches, and save the merged copy.
          writeGuidance(scope, (current) => mergeProgress(current, result.state!, true));
          writeMeta(scope, { revision: result.revision, dirty: true });
          saving = false;
          return save(attempt + 1);
        }
      } finally {
        saving = false;
      }
    };

    const onChange = () => {
      if (!ready || cancelled) return;
      if (!changed(toProgress(readGuidance(scope)), last) && !readMeta(scope).dirty) return;
      writeMeta(scope, { ...readMeta(scope), dirty: true });
      clearTimeout(timer);
      timer = setTimeout(() => { void save(); }, 800);
    };
    const unsubscribe = subscribeGuidance(onChange);

    void (async () => {
      // A copy the server already supplied with the page was applied during the first render; otherwise read it now.
      const remote = seeded ? { state: null, revision: readMeta(scope).revision } : await loadGuidanceProgressAction(workspace);
      if (cancelled) return;
      if (!seeded && remote) applyRemoteProgress(scope, remote);
      last = toProgress(readGuidance(scope));
      ready = true;
      if (seeded || remote) await save();
    })();

    return () => { cancelled = true; clearTimeout(timer); unsubscribe(); };
  }, [scope, workspace, enabled, seeded]);
}
