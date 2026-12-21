'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { tutorialById, tutorialForPath, tutorialRevision, type GuidanceWorkspace } from '@/lib/guidance/registry';
import { tutorialStatus, useGuidanceState, type GuidanceState } from '@/lib/guidance/store';
import { GuidedTour } from './guided-tour';
import { requestTourNavigation } from '@/lib/guidance/navigation';
import { FirstVisitOffer } from './first-visit-offer';

export interface GettingStarted { href: string }

interface GuidanceContextValue {
  scope: string;
  workspace: GuidanceWorkspace;
  eligible: readonly string[];
  state: GuidanceState;
  update: (fn: (state: GuidanceState) => GuidanceState) => void;
  start: (id: string) => void;
  gettingStarted: (GettingStarted & { complete: boolean }) | null;
  /** An activation guide is open on this page: automatic tutorial suggestions wait. */
  setActivationOpen: (open: boolean) => void;
  hydrated: boolean;
}

const GuidanceContext = createContext<GuidanceContextValue | null>(null);

export function useGuidance(): GuidanceContextValue | null {
  return useContext(GuidanceContext);
}

/**
 * UGS-01A/E: one guidance context per authenticated workspace. The server supplies the opaque scope (account, business, membership context)
 * and the tutorials the existing permission-filtered navigation authorizes; this provider runs at most one tour at a time and offers each
 * page's tutorial at most once.
 */
export function GuidanceProvider({ scope, workspace, eligible, gettingStarted = null, children }: {
  scope: string; workspace: GuidanceWorkspace; eligible: readonly string[]; gettingStarted?: GettingStarted | null; children: ReactNode;
}) {
  const [state, update] = useGuidanceState(scope);
  const [activationOpen, setActivationOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const pathname = usePathname() ?? '/';
  useEffect(() => setHydrated(true), []);

  const start = useCallback((id: string) => {
    const tutorial = tutorialById(id);
    if (!tutorial || !eligible.includes(id)) return;
    const revision = tutorialRevision(tutorial);
    requestTourNavigation();
    update((s) => ({
      ...s,
      active: { id, step: 0 },
      offered: s.offered.includes(id) ? s.offered : [...s.offered, id],
      tutorials: { ...s.tutorials, [id]: { status: s.tutorials[id]?.status === 'completed' && s.tutorials[id]?.revision === revision ? 'completed' : 'in_progress', step: 0, revision } },
    }));
  }, [eligible, update]);

  // A page's tutorial is suggested at most once: it is recorded as offered the moment it appears.
  const [offerId, setOfferId] = useState<string | null>(null);
  const candidate = hydrated && state.suggestions && !activationOpen && !state.active ? tutorialForPath(pathname, eligible) : undefined;
  const candidateId = candidate && !state.offered.includes(candidate.id) && tutorialStatus(state, candidate.id, tutorialRevision(candidate)) === 'new' ? candidate.id : null;
  useEffect(() => { setOfferId(null); }, [pathname]);
  useEffect(() => {
    if (!candidateId || offerId) return;
    setOfferId(candidateId);
    update((s) => (s.offered.includes(candidateId) ? s : { ...s, offered: [...s.offered, candidateId] }));
  }, [candidateId, offerId, update]);
  const dismissOffer = useCallback(() => setOfferId(null), []);

  const complete = hydrated && state.activation.complete;
  const started = useMemo(() => (gettingStarted ? { href: gettingStarted.href, complete } : null), [gettingStarted, complete]);
  const value = useMemo<GuidanceContextValue>(() => ({
    scope, workspace, eligible, state, update, start, gettingStarted: started, setActivationOpen, hydrated,
  }), [scope, workspace, eligible, state, update, start, started, hydrated]);

  return (
    <GuidanceContext.Provider value={value}>
      {children}
      {hydrated && state.active && eligible.includes(state.active.id) ? <GuidedTour key={state.active.id} /> : null}
      {offerId && !state.active && !activationOpen && state.suggestions ? <FirstVisitOffer key={offerId} tutorialId={offerId} onClose={dismissOffer} /> : null}
    </GuidanceContext.Provider>
  );
}
