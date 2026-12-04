import { LOYALTY_PROGRAM_TYPES, STARTER_LOOKS, STARTER_STYLES, isProgramAvailable, type LoyaltyProgramType, type StarterStyle } from '@echo-grid-feedback/shared-types';
import { validateCardDesign, type CardDesign, type ProgressStyle } from './card-design';

/**
 * A11 starter card templates: five editable starting looks for each of the eight canonical programme types (LP-01..LP-08, the SAME registry the
 * programme engine uses; LP-08 is listed but flagged unavailable until its evidence prerequisite exists). A starter is only a CardDesign: purely visual,
 * validated by the existing card-design module (allowlisted keys, contrast, no rules, balances or links). Applying one writes an ordinary draft design
 * through the existing service, and every visual property stays editable. Nothing here knows an earning rule or a customer.
 */
export { STARTER_STYLES, type StarterStyle };
const PALETTES = STARTER_LOOKS;

const TYPES: Record<LoyaltyProgramType, { name: string; progress: ProgressStyle; terms: string }> = {
  'LP-01': { name: 'Stamp card', progress: 'stamps_grid', terms: 'Show this card when you pay. Programme terms apply.' },
  'LP-02': { name: 'Points card', progress: 'progress_bar', terms: 'Points are added after each qualifying purchase. Programme terms apply.' },
  'LP-03': { name: 'Rewards card', progress: 'progress_bar', terms: 'Earn as you spend. Programme terms apply.' },
  'LP-04': { name: 'Milestone card', progress: 'progress_bar', terms: 'Reach each milestone to unlock its reward. Programme terms apply.' },
  'LP-05': { name: 'Streak card', progress: 'ring', terms: 'Keep your streak going to earn rewards. Programme terms apply.' },
  'LP-06': { name: 'Off-peak card', progress: 'ring', terms: 'Visit at quieter times for bonus rewards. Programme terms apply.' },
  'LP-07': { name: 'Missions card', progress: 'progress_bar', terms: 'Complete missions to earn rewards. Programme terms apply.' },
  'LP-08': { name: 'Favourites card', progress: 'stamps_grid', terms: 'Rewards apply to selected products. Programme terms apply.' },
};

export interface StarterCardDesign {
  /** Stable identifier, e.g. `LP-01.classic`. */
  id: string;
  programmeType: LoyaltyProgramType;
  style: StarterStyle;
  /** Whether the programme type itself can be activated today (the canonical registry). */
  programmeAvailable: boolean;
  design: CardDesign;
}

function build(type: LoyaltyProgramType, style: StarterStyle): StarterCardDesign {
  const p = PALETTES[style];
  const t = TYPES[type];
  const design = validateCardDesign({
    programmeName: t.name, backgroundColor: p.backgroundColor, textColor: p.textColor, accentColor: p.accentColor, stampIcon: p.icon, layout: p.layout, typography: p.typography,
    progressStyle: t.progress, showTier: false, showRewardAvailability: true, showQr: true, termsText: t.terms,
  });
  return { id: `${type}.${style}`, programmeType: type, style, programmeAvailable: isProgramAvailable(type), design };
}

export const STARTER_CARD_DESIGNS: readonly StarterCardDesign[] = Object.freeze(LOYALTY_PROGRAM_TYPES.flatMap((type) => STARTER_STYLES.map((style) => build(type, style))));

export function listStarterCardDesigns(type?: string): readonly StarterCardDesign[] {
  return type === undefined ? STARTER_CARD_DESIGNS : STARTER_CARD_DESIGNS.filter((s) => s.programmeType === type);
}
export function findStarterCardDesign(id: string): StarterCardDesign | undefined {
  return STARTER_CARD_DESIGNS.find((s) => s.id === id);
}
