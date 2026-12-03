/** CCP-FINAL-03: DTOs and pure helpers for the Communications screen. Nothing here contacts a customer. */
export const CAMPAIGN_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export const CAMPAIGN_SEGMENTS = ['champions', 'loyal', 'growing', 'new', 'needs_attention', 'at_risk', 'inactive', 'lost'] as const;
export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'completed' | 'cancelled';

export interface CampaignDto {
  id: string; name: string; channel: CampaignChannel; subject: string | null; body: string; status: CampaignStatus;
  audience: { kind: 'all_members' } | { kind: 'rfm_segment'; segment: string };
  scheduledFor: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null;
}
export interface PolicyDto { frequencyMax: number; frequencyWindowHours: number; enabledChannels: string[] }
export interface DeliveryStatsDto { byStatus: Record<string, number>; blockedBy: Record<string, number> }
export interface EstimateDto {
  audienceSize: number; considered: number; sampled: boolean; deliveryAuthorized: boolean;
  estimate: { eligible: number; total: number; blocked: Record<string, number> };
}
export interface PreviewDto { channel: CampaignChannel; subject: string | null; body: string; characters: number; smsSegments: number | null; encoding: 'gsm7' | 'ucs2' | null; synthetic: true }

/** Which row actions apply to a campaign in this state. Mirrors the server's transitions; the server still decides. */
export function campaignActions(status: CampaignStatus): Array<'schedule' | 'dispatch_synthetic' | 'cancel'> {
  switch (status) {
    case 'draft': return ['schedule', 'cancel'];
    case 'scheduled': return ['dispatch_synthetic', 'cancel'];
    case 'sending': return ['dispatch_synthetic', 'cancel'];
    default: return [];
  }
}

/** A datetime-local value (the business's wall clock) to the UTC instant, using the business timezone. Returns null when unparseable or when the local time does not exist. */
export function localDateTimeToIso(value: string, timeZone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number) as [number, number, number, number, number];
  const target = Date.UTC(y, mo - 1, d, h, mi);
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  const asLocal = (ms: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  };
  let guess = target - (asLocal(target) - target);
  guess = target - (asLocal(guess) - guess);
  return asLocal(guess) === target ? new Date(guess).toISOString() : null;
}
