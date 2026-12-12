export interface RedemptionWindow {
  opens: string;
  closes: string;
  startsOn?: string | undefined;
  endsOn?: string | undefined;
  recurrence: { kind: 'daily' } | { kind: 'weekly'; weekdays: number[] } | { kind: 'monthly'; day: number };
}

export type RedemptionSchedule =
  | { mode: 'anytime' }
  | { mode: 'scheduled'; timeZone: string; windows: RedemptionWindow[] };

export type RedemptionAvailability =
  | { mode: 'anytime'; open: true }
  | { mode: 'scheduled'; open: boolean; timeZone: string; window: { opensAt: string; closesAt: string } | null };

export interface ProgrammeRedemptionScheduleView {
  schedule: RedemptionSchedule;
  availability: RedemptionAvailability;
}
