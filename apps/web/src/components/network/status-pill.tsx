import { Badge } from '@/components/ui/badge';

/** The four states a Business Network step or fact can be in. */
export type NetworkStatus = 'done' | 'action' | 'waiting' | 'blocked';

const VARIANT = { done: 'success', action: 'brand', waiting: 'warning', blocked: 'neutral' } as const;
/** A shape cue so the state never depends on colour alone. Decorative; the label carries the meaning. */
const MARK: Record<NetworkStatus, string> = { done: '✓', action: '→', waiting: '…', blocked: '–' };

export function StatusPill({ status, label }: { status: NetworkStatus; label: string }) {
  return (
    <Badge variant={VARIANT[status]} data-network-status={status}>
      <span aria-hidden="true" className="me-1">{MARK[status]}</span>
      {label}
    </Badge>
  );
}
