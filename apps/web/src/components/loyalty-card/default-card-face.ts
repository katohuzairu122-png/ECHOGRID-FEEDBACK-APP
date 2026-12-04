import type { CardFaceDesign } from '@echo-grid-feedback/shared-types';

/** The look a customer card uses when the business has not published a design yet: the existing "classic" starter palette. Appearance only. */
export const DEFAULT_CARD_FACE: CardFaceDesign = {
  programmeName: '',
  backgroundColor: '#1f3d36',
  textColor: '#ffffff',
  accentColor: '#f5c542',
  stampIcon: 'star',
  progressStyle: 'stamps_grid',
  layout: 'classic',
  typography: 'sans',
  showRewardAvailability: true,
  showQr: false,
  termsText: '',
};
