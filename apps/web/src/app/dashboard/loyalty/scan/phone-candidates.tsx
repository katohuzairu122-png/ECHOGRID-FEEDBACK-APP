'use client';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { LOOKUP_CANDIDATE_MIN_DIGITS, normalizePhone, type LookupCandidateDto } from '@echo-grid-feedback/shared-types';
import { counterCandidatesAction, type CounterCandidatesState } from '@/lib/actions/unified-qr';
import styles from '@/components/cashier/cashier-counter.module.css';

/** HFR-11-R02: debounce before a progressive search (owner-approved proposal, reviewed with the lookup limits). */
export const CANDIDATE_DEBOUNCE_MS = 300;

/**
 * Progressive phone recognition under the counter lookup field. It watches the form (the typed number and the selected country), waits for a quiet moment,
 * and asks the server for this business's own matching members once the partial number holds at least seven digits. Results are masked; choosing one opens it
 * through the same serving action as any other identification. It writes nothing, never searches while an action is in flight, and keeps no history.
 */
export function PhoneCandidates({ formRef, branchId, disabled, onChoose }: {
  formRef: RefObject<HTMLFormElement | null>;
  branchId: string;
  disabled: boolean;
  /** Called with the chosen candidate's handle; the parent submits it through the existing serving action. */
  onChoose: (handle: string) => void;
}) {
  const t = useTranslations('loyalty.staff.serve');
  const [result, setResult] = useState<CounterCandidatesState | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      const token = (form.elements.namedItem('token') as HTMLInputElement | null)?.value ?? '';
      const iso = (form.elements.namedItem('countryIso') as HTMLInputElement | null)?.value ?? '';
      const parsed = normalizePhone(token, iso, { prefix: true });
      const mine = ++seq.current;
      // Fewer than seven digits, letters (a QR token) or an unknown country: nothing is sent and nothing is shown.
      if (!parsed.ok || parsed.e164.length - 1 < LOOKUP_CANDIDATE_MIN_DIGITS) { setResult(null); return; }
      void counterCandidatesAction(token, iso, branchId).then((next) => { if (mine === seq.current) setResult(next); });
    };
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, CANDIDATE_DEBOUNCE_MS); };
    form.addEventListener('input', schedule);
    form.addEventListener('change', schedule);
    return () => { clearTimeout(timer); seq.current += 1; form.removeEventListener('input', schedule); form.removeEventListener('change', schedule); };
  }, [formRef, branchId]);

  if (!result) return null;
  if (result.status === 'throttled') return <p role="status" className={styles.hint}>{t('errors.lookupThrottled')}</p>;
  if (result.status === 'error') return <p role="status" className={styles.hint}>{t('errors.unavailable')}</p>;
  // No match is silent: the field and the Find customer button stay the way forward, and nothing says whether a number exists elsewhere.
  if (result.candidates.length === 0) return null;
  return (
    <ul className={styles.candidates} aria-label={t('findCustomer')} data-testid="phone-candidates">
      {result.candidates.map((candidate: LookupCandidateDto) => (
        <li key={candidate.handle}>
          <button type="button" className={styles.candidate} disabled={disabled} onClick={() => onChoose(candidate.handle)}>
            <bdi>{candidate.displayName}</bdi>
            <bdi dir="ltr">{candidate.phoneMasked}</bdi>
          </button>
        </li>
      ))}
    </ul>
  );
}
