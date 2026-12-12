import type { CSSProperties, ReactNode } from 'react';
import type { CardFaceDesign, StampCardState } from '@echo-grid-feedback/shared-types';
import { LogoMark } from '@/components/brand/logo';
import { StampImage } from './stamp-image';
import { LogoImage } from './logo-image';

/**
 * OD-37: the ONE presentational card face, shared by the customer's card and the business's customization preview. It renders appearance only (a visual
 * design) over progress it is GIVEN. It never computes a balance, threshold, eligibility or redemption: the caller supplies stamps, threshold, state and any
 * QR credential from the authoritative services. It contains no editing control, so business customization never appears in the customer interface.
 */
export interface CardFaceLabels {
  /** e.g. "2 of 5 stamps" */
  count: string;
  /** e.g. "Complete the card to earn: Free coffee" */
  reward: string;
  /** Short state line, e.g. "Reward ready". */
  state: string;
  poweredBy: string;
  qr?: string | undefined;
}
export interface CardFaceImages { logo?: string | undefined; background?: string | undefined; product?: string | undefined; earnedStamp?: string | undefined; unearnedStamp?: string | undefined }

const FONT: Record<CardFaceDesign['typography'], CSSProperties> = {
  sans: { fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  serif: { fontFamily: 'Georgia, "Times New Roman", serif' },
  rounded: { fontFamily: 'ui-rounded, "Nunito", "Segoe UI", system-ui, sans-serif' },
  display: { fontFamily: '"Trebuchet MS", ui-sans-serif, system-ui, sans-serif', letterSpacing: '0.04em', fontWeight: 700 },
};

/** Small stamp glyphs (24x24 viewBox). Decorative only. */
const GLYPH: Record<string, string> = {
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 017-2.5A4 4 0 0119 10c0 5.6-7 10-7 10z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2-4-6-3-5 0M12 7c2-4 6-3 5 0',
  crown: 'M4 18l-1-11 5 4 4-6 4 6 5-4-1 11z',
  bag: 'M5 8h14l-1 12H6zM9 8a3 3 0 016 0',
  coffee: 'M5 8h11v6a5 5 0 01-5 5H10a5 5 0 01-5-5zM16 9h2a2 2 0 010 5h-2',
  scissors: 'M6 6a2 2 0 100 .01M6 18a2 2 0 100 .01M8 7.5L20 17M8 16.5L20 7',
  dumbbell: 'M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12',
  cutlery: 'M7 3v8M5 3v5a2 2 0 004 0V3M7 11v10M17 3c-2 2-2 6 0 8v10',
};

function Glyph({ name, colour }: { name: string; colour: string }) {
  return (
    <svg viewBox="0 0 24 24" width="62%" height="62%" fill="none" stroke={colour} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={GLYPH[name] ?? GLYPH.star} />
    </svg>
  );
}

function Stamps({ design, stamps, threshold, redeemed, images }: { design: CardFaceDesign; stamps: number; threshold: number; redeemed: boolean; images?: CardFaceImages | undefined }) {
  const art = images?.earnedStamp && images.unearnedStamp ? { earned: images.earnedStamp, unearned: images.unearnedStamp } : null;
  const total = Math.max(1, Math.min(20, threshold));
  const filled = Math.min(total, stamps);
  const per = total <= 6 ? total : total <= 10 ? Math.ceil(total / 2) : Math.ceil(total / 3);
  return (
    <ol className="grid w-full min-w-0 gap-1.5" style={{ gridTemplateColumns: `repeat(${per}, minmax(0, 1fr))` }} data-testid="card-stamps" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => {
        const on = i < filled;
        const icon = (
          <li key={i} data-filled={on} className="flex aspect-square items-center justify-center rounded-full border-2" style={{ borderColor: design.accentColor, backgroundColor: on ? design.accentColor : 'transparent', opacity: redeemed ? 0.55 : 1 }}>
            {on ? <Glyph name={design.stampIcon} colour={design.backgroundColor} /> : null}
          </li>
        );
        if (!art) return icon;
        return (
          <li key={i} data-filled={on} data-custom-stamp="" className="flex aspect-square items-center justify-center overflow-hidden rounded-full" style={{ opacity: redeemed ? 0.55 : 1 }}>
            <StampImage src={on ? art.earned : art.unearned} fallback={<span className="flex h-full w-full items-center justify-center rounded-full border-2" style={{ borderColor: design.accentColor, backgroundColor: on ? design.accentColor : 'transparent' }}>{on ? <Glyph name={design.stampIcon} colour={design.backgroundColor} /> : null}</span>} />
          </li>
        );
      })}
    </ol>
  );
}

function Ring({ design, fraction, label }: { design: CardFaceDesign; fraction: number; label: string }) {
  const r = 28, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 72 72" width="84" height="84" aria-hidden="true" data-testid="card-ring">
      <circle cx="36" cy="36" r={r} fill="none" stroke={design.accentColor} strokeOpacity="0.25" strokeWidth="7" />
      <circle cx="36" cy="36" r={r} fill="none" stroke={design.accentColor} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${c * fraction} ${c}`} transform="rotate(-90 36 36)" />
      <text x="36" y="40" textAnchor="middle" fontSize="13" fontWeight="700" fill={design.textColor}>{label}</text>
    </svg>
  );
}

function Bar({ design, fraction }: { design: CardFaceDesign; fraction: number }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: `${design.accentColor}40` }} aria-hidden="true" data-testid="card-bar">
      <div className="h-full rounded-full" style={{ width: `${Math.round(fraction * 100)}%`, backgroundColor: design.accentColor }} />
    </div>
  );
}

export interface LoyaltyCardFaceProps {
  design: CardFaceDesign;
  state: StampCardState;
  stamps: number;
  threshold: number;
  labels: CardFaceLabels;
  images?: CardFaceImages | undefined;
  /** An authoritative QR credential supplied by the caller. Never generated here. */
  qr?: ReactNode;
  /** The customer's "Show QR" action (opens the identity QR). Rendered under the card details; never carries a credential itself. */
  qrAction?: ReactNode;
  /** A large figure shown on the card (a points balance), already formatted by the caller from the authoritative service. */
  figure?: string | undefined;
  /** Programmes with no per-customer progress (off-peak) render no progress indicator. */
  hideProgress?: boolean | undefined;
  /** Optional read-only membership details for a cashier scan, not actions or privileges. */
  details?: ReactNode;
  /** True when this is a sample (the business preview). */
  sample?: boolean | undefined;
}

export function LoyaltyCardFace({ design, state, stamps, threshold, labels, images, qr, qrAction, figure, hideProgress, details, sample }: LoyaltyCardFaceProps) {
  const fraction = threshold > 0 ? Math.min(1, stamps / threshold) : 0;
  const ready = state === 'reward_ready';
  const redeemed = state === 'redeemed';
  const layout = design.layout;
  const progress = hideProgress ? null :
    design.progressStyle === 'ring' ? <Ring design={design} fraction={fraction} label={`${Math.min(stamps, threshold)}/${threshold}`} />
    : design.progressStyle === 'progress_bar' ? <Bar design={design} fraction={fraction} />
    : threshold > 20 ? <Bar design={design} fraction={fraction} />
    : <Stamps design={design} stamps={stamps} threshold={threshold} redeemed={redeemed} images={images} />;
  // The logo's plate is the colour the logo is NOT sitting on: the card colour on the (accent) banner, a soft accent tint elsewhere.
  const logoPlate = layout === 'banner' ? design.backgroundColor : `${design.accentColor}33`;
  const logoEl = images?.logo ? <LogoImage src={images.logo} plate={logoPlate} border={layout === 'banner' ? `${design.backgroundColor}` : `${design.accentColor}66`} /> : null;
  const header = (
    <div className={layout === 'centered' ? 'flex min-w-0 flex-col items-center gap-2 text-center' : 'flex min-w-0 items-center gap-3'}>
      {logoEl}
      <p className={`${layout === 'compact' ? 'text-base' : 'text-lg'} min-w-0 break-words`} style={{ fontWeight: 700 }} data-testid="card-name" dir="auto">{design.programmeName}</p>
    </div>
  );
  const product = images?.product ? <img src={images.product} alt="" className="h-20 w-20 rounded-lg object-cover" data-testid="card-product" /> : null;
  const figureEl = figure ? <p className={`${layout === 'split' || figure.length > 14 ? 'text-xl' : 'text-4xl'} font-bold leading-none`} data-testid="card-figure" dir="auto">{figure}</p> : null;
  const status = labels.state ? (
    <p className="w-fit rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: ready ? design.accentColor : `${design.accentColor}33`, color: ready ? design.backgroundColor : design.textColor }} data-testid="card-state">{labels.state}</p>
  ) : null;
  const qrTile = design.showQr && (qr || sample) ? (
    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-white p-1" data-testid="card-qr" aria-label={labels.qr}>
      {qr ?? <span className="block h-full w-full" style={{ background: 'repeating-conic-gradient(#111 0% 25%, #fff 0% 50%) 0 0 / 8px 8px' }} aria-hidden="true" />}
    </div>
  ) : null;
  const rewardLine = design.showRewardAvailability && labels.reward ? <p className="text-sm" style={{ opacity: 0.92 }} data-testid="card-reward">{labels.reward}</p> : null;
  const foot = (
    <div className="flex items-end justify-between gap-3">
      <p className="flex items-center gap-1 text-[10px] opacity-70"><LogoMark size={12} className="shrink-0" />{labels.poweredBy}</p>
      {qrTile}
    </div>
  );
  const body =
    layout === 'banner' ? (
      <>
        <div className="-mx-5 -mt-5 mb-1 px-5 py-3" style={{ backgroundColor: design.accentColor, color: design.backgroundColor }}>{header}</div>
        {figureEl}{progress}{rewardLine}{status}{foot}
      </>
    ) : layout === 'split' ? (
      <>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">{header}{figureEl}{rewardLine}{status}{product}</div>
          <div className="flex items-center justify-center">{progress}</div>
        </div>
        {foot}
      </>
    ) : layout === 'centered' ? (
      <><div className="flex flex-col items-center gap-3 text-center">{header}{figureEl}{progress}{rewardLine}{status}{product}</div>{foot}</>
    ) : layout === 'compact' ? (
      <><div className="flex items-center justify-between gap-3">{header}{status}</div>{figureEl}{progress}{rewardLine}{foot}</>
    ) : (
      <>{header}{figureEl}<div className="flex items-center gap-4">{progress}{product}</div>{rewardLine}{status}{foot}</>
    );
  const card = (
    <div
      className="relative flex w-full max-w-md flex-col gap-3 overflow-hidden rounded-2xl p-5 shadow-sm"
      style={{ backgroundColor: design.backgroundColor, color: design.textColor, ...FONT[design.typography], ...(images?.background ? { backgroundImage: `url("${images.background.replace(/"/g, '%22')}")`, backgroundSize: 'cover' } : {}), ...(ready ? { boxShadow: `0 0 0 3px ${design.accentColor}` } : {}) }}
      data-testid="loyalty-card-face" data-layout={layout} data-state={state} data-typography={design.typography}
      {...(details ? { role: 'group' } : {
        role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100,
        'aria-valuenow': Math.round(fraction * 100), 'aria-valuetext': `${labels.count}. ${labels.state}`,
      })} aria-label={design.programmeName}
    >
      {body}
      {details ?? <p className="text-xs" style={{ opacity: 0.9 }} data-testid="card-count">{labels.count}</p>}
      {design.termsText ? <p className="text-[11px] leading-4" style={{ opacity: 0.75 }} data-testid="card-terms" dir="auto">{design.termsText}</p> : null}
    </div>
  );
  // The action sits beside the card, not inside it: the card is role=progressbar, whose children are presentational.
  return qrAction ? (
    <div className="flex w-full max-w-md flex-col gap-3" data-testid="card-with-qr-action">{card}{qrAction}</div>
  ) : card;
}
