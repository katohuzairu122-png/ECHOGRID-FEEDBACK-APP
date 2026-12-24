'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { tutorialById, tutorialRevision, type GuidanceWorkspace } from '@/lib/guidance/registry';
import { tutorialStatus, useGuidanceState, type GuidanceState } from '@/lib/guidance/store';
import { GuidedTour } from './guided-tour';
import { requestTourNavigation } from '@/lib/guidance/navigation';
import { automaticOffer, type OfferContext } from '@/lib/guidance/refinement-policy';
import { OperationalBusyContext } from '@/lib/guidance/operational-busy';
import { FirstVisitOffer } from './first-visit-offer';
import { applyRemoteProgress, useGuidanceSync } from '@/lib/guidance/sync';
import type { GuidanceProgressDto } from '@echo-grid-feedback/shared-types';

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

/**
 * The context carries only values that do not change while the page hydrates (scope, eligibility and stable actions). Browser-local state is
 * read by each consumer itself: a context value that changed during hydration would force React to re-render page content still streaming
 * in, which makes it client-render that content and briefly show it twice.
 */
type StableGuidance = Omit<GuidanceContextValue, 'state' | 'hydrated' | 'gettingStarted'> & { gettingStarted: GettingStarted | null };
const GuidanceContext = createContext<StableGuidance | null>(null);

const subscribeNothing = () => () => {};
const onClient = () => true;
const onServer = () => false;

export function useGuidance(): GuidanceContextValue | null {
  const stable = useContext(GuidanceContext);
  const [state] = useGuidanceState(stable?.scope ?? '');
  const hydrated = useSyncExternalStore(subscribeNothing, onClient, onServer);
  if (!stable) return null;
  const complete = hydrated && state.activation.complete;
  return { ...stable, state, hydrated, gettingStarted: stable.gettingStarted ? { href: stable.gettingStarted.href, complete } : null };
}

/**
 * UGS-01A/E: one guidance context per authenticated workspace. The server supplies the opaque scope (account, business, membership context)
 * and the tutorials the existing permission-filtered navigation authorizes; this provider runs at most one tour at a time and offers each
 * page's tutorial at most once.
 */
export function GuidanceProvider({ scope, workspace, eligible, audience = 'unavailable', gettingStarted = null, sync = true, initialProgress, children }: {
  scope: string; workspace: GuidanceWorkspace; eligible: readonly string[]; audience?: OfferContext['audience']; gettingStarted?: GettingStarted | null;
  /** UGS-02: keep progress in step with the account's saved copy across devices. */
  sync?: boolean;
  /**
   * The account's saved copy, read on the server with the page so it applies before any guide decides whether to open. `null` means the
   * server tried and could not read it (the browser copy keeps working and is not read again here); leave it out to read it from the client.
   */
  initialProgress?: GuidanceProgressDto | null | undefined;
  children: ReactNode;
}) {
  // Applied once, during the first client render (before child effects run); never on the server, where there is no browser copy.
  const [seeded] = useState(() => {
    if (!sync || initialProgress === undefined || typeof window === 'undefined') return false;
    if (initialProgress) applyRemoteProgress(scope, initialProgress);
    return true;
  });
  const [state, update] = useGuidanceState(scope);
  useGuidanceSync(scope, workspace, sync, seeded);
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
  // HFR-09B: the policy decides, from the verified audience; cashiers and unresolved audiences get explicit help only. Operational surfaces
  // (scan, transaction, modal) report themselves through setOperationalBusy so a suggestion never interrupts them.
  const [busyCount, setBusyCount] = useState(0);
  const operationalBusy = busyCount > 0;
  const setOperationalBusy = useCallback((busy: boolean) => setBusyCount((n) => Math.max(0, n + (busy ? 1 : -1))), []);
  const candidateId = automaticOffer({
    pathname, eligible, audience, hydrated, suggestions: state.suggestions, activationOpen, active: Boolean(state.active), operationalBusy,
    offered: state.offered, status: (id, revision) => tutorialStatus(state, id, revision),
  });
  useEffect(() => { setOfferId(null); }, [pathname]);
  useEffect(() => {
    if (!candidateId || offerId) return;
    setOfferId(candidateId);
    update((s) => (s.offered.includes(candidateId) ? s : { ...s, offered: [...s.offered, candidateId] }));
  }, [candidateId, offerId, update]);
  const dismissOffer = useCallback(() => setOfferId(null), []);

  const value = useMemo<StableGuidance>(() => ({
    scope, workspace, eligible, update, start, gettingStarted, setActivationOpen,
  }), [scope, workspace, eligible, update, start, gettingStarted]);

  return (
    <GuidanceContext.Provider value={value}>
      <OperationalBusyContext.Provider value={setOperationalBusy}>{children}</OperationalBusyContext.Provider>
      {hydrated && state.active && eligible.includes(state.active.id) ? <GuidedTour key={state.active.id} /> : null}
      {offerId && !state.active && !activationOpen && !operationalBusy && state.suggestions ? <FirstVisitOffer key={offerId} tutorialId={offerId} onClose={dismissOffer} /> : null}
    </GuidanceContext.Provider>
  );
}
