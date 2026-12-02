import { CARD_LIMITS, CardDesignError, contrastRatio, validateCardDesign, type CardDesign } from './card-design';

/**
 * CCP-CONT-01: validate a card design WITHOUT storing it, so the designer can show the business exactly what the server will accept. The same pure
 * rules as save and publish run here (allowlisted visual keys, colours, asset references, contrast); the response adds the measured contrast ratios
 * and the required minimums so the screen can explain a failure. Pure and deterministic; nothing is persisted and no asset is looked up here
 * (asset ownership is checked at publish time against the registry).
 */
export type CardPreview =
  | { ok: true; design: CardDesign; contrast: { text: number; accent: number }; minimums: { text: number; accent: number } }
  | { ok: false; message: string };

const round = (n: number) => Math.round(n * 100) / 100;

export function previewCardDesign(input: Record<string, unknown>): CardPreview {
  try {
    const design = validateCardDesign(input);
    return {
      ok: true,
      design,
      contrast: { text: round(contrastRatio(design.backgroundColor, design.textColor)), accent: round(contrastRatio(design.backgroundColor, design.accentColor)) },
      minimums: { text: CARD_LIMITS.minTextContrast, accent: CARD_LIMITS.minAccentContrast },
    };
  } catch (error) {
    if (error instanceof CardDesignError) return { ok: false, message: error.message };
    throw error;
  }
}
