'use client';
import { createContext, useContext, useEffect } from 'react';

/**
 * HFR-09B: operational surfaces (camera scan, a customer being served, a modal) report themselves here so automatic tutorial suggestions never
 * interrupt them. Reference counted by the provider, so overlapping surfaces cannot release each other. Outside a guidance provider (public pages,
 * tests) the hook does nothing. It only suppresses offers; it never records progress and never authorizes anything.
 */
export const OperationalBusyContext = createContext<((busy: boolean) => void) | null>(null);

export function useOperationalBusy(busy: boolean): void {
  const report = useContext(OperationalBusyContext);
  useEffect(() => {
    if (!report || !busy) return;
    report(true);
    return () => report(false);
  }, [report, busy]);
}
