'use client';

import { useCallback, useMemo, useState } from 'react';

/**
 * GUIDED-UX-01C: the sequencing half of the guided-step engine. It owns only which step is showing, which steps were completed and whether
 * the current step's problems are visible. It never validates content itself (the feature supplies `issueCount`, the server validates again)
 * and never decides authorization.
 */
export interface UseGuidedFlowOptions {
  /** Ordered step ids. Skipped steps are removed by the caller before they reach the hook (the survey wizard drops `format` for legacy surveys). */
  steps: readonly string[];
  /** Number of validation problems on one step. */
  issueCount: (stepId: string) => number;
  /** Steps where Next is never blocked (read-only preview and the final gate). */
  lenientSteps?: readonly string[];
  /** Step to open on (a deep link, or a static rendering of one step). Defaults to the first; an unknown id falls back to it. */
  initialStepId?: string;
}

export interface GuidedFlow {
  stepId: string;
  index: number;
  count: number;
  isFirst: boolean;
  isLast: boolean;
  showErrors: boolean;
  completed: ReadonlySet<string>;
  /** Moves forward when the current step is valid; otherwise reveals the problems and returns false. */
  next: () => boolean;
  back: () => void;
  /** Jumps to an earlier or the current step only; forward jumps are refused. */
  goTo: (stepId: string) => boolean;
  reset: () => void;
}

export function useGuidedFlow({ steps, issueCount, lenientSteps = [], initialStepId }: UseGuidedFlowOptions): GuidedFlow {
  const [index, setIndex] = useState(() => Math.max(0, initialStepId ? steps.indexOf(initialStepId) : 0));
  const [showErrors, setShowErrors] = useState(false);
  const [completed, setCompleted] = useState<ReadonlySet<string>>(() => new Set());
  const safeIndex = Math.min(index, Math.max(steps.length - 1, 0));
  const stepId = steps[safeIndex] ?? '';

  const next = useCallback(() => {
    if (issueCount(stepId) > 0 && !lenientSteps.includes(stepId)) { setShowErrors(true); return false; }
    setShowErrors(false);
    setCompleted((c) => new Set(c).add(stepId));
    setIndex((i) => Math.min(steps.length - 1, i + 1));
    return true;
  }, [issueCount, lenientSteps, stepId, steps.length]);

  const back = useCallback(() => { setShowErrors(false); setIndex((i) => Math.max(0, i - 1)); }, []);

  const goTo = useCallback((target: string) => {
    const at = steps.indexOf(target);
    if (at < 0 || at > safeIndex) return false;
    setShowErrors(false);
    setIndex(at);
    return true;
  }, [safeIndex, steps]);

  const reset = useCallback(() => { setIndex(0); setShowErrors(false); setCompleted(new Set()); }, []);

  return useMemo(() => ({
    stepId, index: safeIndex, count: steps.length, isFirst: safeIndex === 0, isLast: safeIndex === steps.length - 1,
    showErrors, completed, next, back, goTo, reset,
  }), [stepId, safeIndex, steps.length, showErrors, completed, next, back, goTo, reset]);
}
