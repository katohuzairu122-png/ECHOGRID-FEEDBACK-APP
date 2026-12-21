'use client';

import { useEffect } from 'react';
import { writeGuidance } from '@/lib/guidance/store';

/** Records the activation state the server just read, so menus elsewhere know whether to offer "Continue getting started". */
export function ActivationStatus({ scope, complete }: { scope: string; complete: boolean }) {
  useEffect(() => {
    writeGuidance(scope, (s) => (s.activation.complete === complete ? s : { ...s, activation: { ...s.activation, complete } }));
  }, [scope, complete]);
  return null;
}
