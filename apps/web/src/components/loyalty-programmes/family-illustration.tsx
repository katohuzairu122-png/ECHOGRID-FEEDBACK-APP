import type { LoyaltyFamily } from '@echo-grid-feedback/shared-types';

/**
 * D12-MASTER-R01 (M05): small decorative SVGs for the eight loyalty families. They only support the visible name and example text (never the only
 * explanation), so they are hidden from assistive technology. currentColor only: they follow the theme, dark mode and RTL (arrows are mirrored in RTL).
 */
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const flip = 'rtl:-scale-x-100 origin-center';

export function FamilyIllustration({ family }: { family: LoyaltyFamily }) {
  const body = {
    frequency: <><circle cx="10" cy="14" r="5" {...P} /><circle cx="24" cy="14" r="5" {...P} /><circle cx="38" cy="14" r="5" {...P} /><path d="M52 14l4 4 7-8" {...P} /></>,
    points: <><path d="M6 14h12" {...P} /><circle cx="30" cy="14" r="6" {...P} /><path d="M40 14h8" {...P} className={flip} /><rect x="52" y="6" width="12" height="16" rx="2" {...P} /></>,
    tiered: <><path d="M6 24v-6h14v6M24 24v-12h14v12M42 24V6h14v18" {...P} /></>,
    cashback: <><circle cx="14" cy="14" r="8" {...P} /><path d="M26 14h14" {...P} className={flip} /><path d="M46 8h14v12H46z" {...P} /><circle cx="53" cy="14" r="2" {...P} /></>,
    subscription: <><rect x="6" y="5" width="30" height="20" rx="3" {...P} /><path d="M12 12h18M12 18h10" {...P} /><path d="M46 8a8 8 0 1 1-2 10" {...P} /><path d="M44 6v6h6" {...P} /></>,
    referral: <><circle cx="14" cy="9" r="4" {...P} /><path d="M7 24c0-5 3-8 7-8s7 3 7 8" {...P} /><path d="M28 14h12" {...P} className={flip} /><circle cx="52" cy="9" r="4" {...P} /><path d="M45 24c0-5 3-8 7-8s7 3 7 8" {...P} /></>,
    achievement: <><path d="M10 14l5 5 9-11" {...P} /><path d="M34 6h16v6a8 8 0 0 1-16 0zM42 20v4M37 24h10" {...P} /></>,
    coalition: <><circle cx="12" cy="14" r="6" {...P} /><circle cx="52" cy="14" r="6" {...P} /><path d="M18 14h28" {...P} strokeDasharray="3 4" /></>,
  }[family];
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 64 28" width="64" height="28" className="shrink-0 text-neutral-500">{body}</svg>;
}
