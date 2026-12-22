'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { findTutorial, tutorialsFor, tutorialSteps, type GuidanceViewer, type Tutorial, type TutorialStep } from '@/lib/guidance/tutorials';
import { EMPTY_GUIDANCE, progressFor, readGuidance, withProgress, writeGuidance, type GuidanceState } from '@/lib/guidance/store';
import { TutorialOverlay } from './tutorial-overlay';

interface GuidanceApi {
  state: GuidanceState;
  viewer: GuidanceViewer;
  available: Tutorial[];
  active: { tutorial: Tutorial; steps: TutorialStep[]; index: number } | null;
  start: (id: string, fromStep?: number) => void;
  go: (index: number) => void;
  finish: () => void;
  dismiss: () => void;
  update: (patch: Partial<GuidanceState>) => void;
}

const Ctx = createContext<GuidanceApi | null>(null);

/** Null outside a guided workspace, so a component can render without the provider (public pages, tests). */
export const useGuidance = () => useContext(Ctx);

/**
 * UGS-01A/E: holds the tutorial progress of ONE scope (account + business + audience) and renders the single tutorial overlay. The scope comes
 * from the server and changes when the account or business changes, which reloads that scope's own state: nothing is shared across scopes.
 */
export function GuidanceProvider({ scope, viewer, children }: { scope: string; viewer: GuidanceViewer; children: ReactNode }) {
  const [state, setState] = useState<GuidanceState>(EMPTY_GUIDANCE);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setState(readGuidance(scope));
    setLoaded(true);
  }, [scope]);

  const commit = useCallback((next: (current: GuidanceState) => GuidanceState) => {
    setState((current) => {
      const value = next(current);
      writeGuidance(scope, value);
      return value;
    });
  }, [scope]);

  const available = useMemo(() => tutorialsFor(viewer), [viewer]);
  const activeEntry = useMemo(() => {
    if (!loaded) return null;
    for (const tutorial of available) {
      const progress = progressFor(state, tutorial.id, tutorial.version);
      if (progress?.status === 'in_progress') {
        const steps = tutorialSteps(tutorial, viewer);
        return { tutorial, steps, index: Math.min(Math.max(progress.step, 0), steps.length - 1) };
      }
    }
    return null;
  }, [available, loaded, state, viewer]);

  const api = useMemo<GuidanceApi>(() => ({
    state, viewer, available, active: activeEntry,
    start: (id, fromStep = 0) => {
      const tutorial = findTutorial(id);
      if (!tutorial || !available.some((t) => t.id === id)) return;
      commit((s) => withProgress(s, id, { version: tutorial.version, status: 'in_progress', step: fromStep }));
    },
    go: (index) => {
      if (!activeEntry) return;
      const { tutorial } = activeEntry;
      commit((s) => withProgress(s, tutorial.id, { version: tutorial.version, status: 'in_progress', step: index }));
    },
    finish: () => {
      if (!activeEntry) return;
      const { tutorial, steps } = activeEntry;
      commit((s) => withProgress(s, tutorial.id, { version: tutorial.version, status: 'completed', step: steps.length - 1 }));
    },
    dismiss: () => {
      if (!activeEntry) return;
      const { tutorial, index } = activeEntry;
      commit((s) => withProgress(s, tutorial.id, { version: tutorial.version, status: 'dismissed', step: index }));
    },
    update: (patch) => commit((s) => ({ ...s, ...patch })),
  }), [state, viewer, available, activeEntry, commit]);

  return (
    <Ctx.Provider value={api}>
      {children}
      {activeEntry ? <TutorialOverlay /> : null}
    </Ctx.Provider>
  );
}
