export interface BrandedProgrammeCardProps {
  businessName: string;
  programmeName: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  /** A ready, business-owned logo asset id (served by the existing card asset route); absent shows the neutral store mark. */
  logoAssetId?: string | undefined;
  sampleBalance: number;
  threshold: number;
  labels: { eyebrow: string; balance: string; points: string; remaining: string; member: string; poweredBy: string; sample: string };
}

/**
 * D12-MASTER-R01: the live customer-facing programme card preview (logo, business, programme name, SAMPLE balance and progress, "Powered by Tentaship").
 * Presentation only: the balance is a labelled sample and no rule, customer or money value is read. Colours come from the validated identity choices.
 */
export function BrandedProgrammeCard({ businessName, programmeName, backgroundColor, textColor, accentColor, logoAssetId, sampleBalance, threshold, labels }: BrandedProgrammeCardProps) {
  const fraction = threshold > 0 ? Math.min(1, Math.max(0, sampleBalance / threshold)) : 0;
  return (
    <div data-testid="branded-card" role="group" aria-label={labels.sample} style={{ backgroundColor, color: textColor }} className="flex w-full max-w-sm flex-col gap-3 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/90" style={{ color: backgroundColor }}>
          {logoAssetId
            ? <img src={`/dashboard/loyalty/card/asset/${logoAssetId}`} alt="" className="size-full object-contain" data-testid="branded-card-logo" />
            : <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9l1.5-5h13L20 9M4 9h16M4 9v10h16V9M9 19v-5h6v5" /></svg>}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" data-testid="branded-card-business">{businessName}</p>
          <p className="text-[11px] uppercase tracking-wide opacity-80">{labels.eyebrow}</p>
        </div>
      </div>
      <p className="break-words text-xl font-bold" data-testid="branded-card-name">{programmeName}</p>
      <div>
        <p className="text-xs opacity-80">{labels.balance}</p>
        <p className="text-2xl font-bold" data-testid="branded-card-balance">{labels.points}</p>
      </div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label={labels.remaining} className="h-2 w-full overflow-hidden rounded-full bg-white/25">
        <div className="h-full rounded-full" style={{ width: `${fraction * 100}%`, backgroundColor: accentColor }} />
      </div>
      <p className="text-sm" style={{ color: accentColor }}>{labels.remaining}</p>
      <div className="flex items-center justify-between text-[11px] uppercase tracking-wide opacity-80">
        <span>{labels.member}</span>
        <span>{labels.poweredBy}</span>
      </div>
      <p className="text-[11px] opacity-70">{labels.sample}</p>
    </div>
  );
}
