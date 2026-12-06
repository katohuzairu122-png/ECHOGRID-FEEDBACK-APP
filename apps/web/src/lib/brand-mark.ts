// GLOBAL-LOGO-01: geometry and palette from the protected original LogoMark.
 // The Owner's transparent reference retains the outline and dots, not the
 // former connector strokes or any rectangular backing plate.
export const BRAND_MARK_VIEWBOX = '0 0 40 40';
export const BRAND_MARK_OUTLINE = 'M20 5C11.716 5 5 10.82 5 18c0 4.09 2.176 7.74 5.59 10.128L9 34l6.46-3.23C16.87 30.905 18.404 31 20 31c8.284 0 15-5.82 15-13S28.284 5 20 5Z';
export const BRAND_MARK_STOPS = ['#06b6d4', '#10b981'] as const;
export const BRAND_MARK_DOTS = [
  [20, 12, '#06b6d4'],
  [14, 15, '#22d3ee'],
  [26, 15, '#34d399'],
  [16.5, 21, '#10b981'],
  [23.5, 21, '#059669'],
] as const;
export const BRAND_MARK_RADIUS = 2.4;

/** Trusted vector fragment for a self-contained printed poster. */
export function brandMarkSvgBody(id: string): string {
  return `<defs><linearGradient id="${id}" x1="4" y1="4" x2="36" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${BRAND_MARK_STOPS[0]}"/><stop offset="1" stop-color="${BRAND_MARK_STOPS[1]}"/></linearGradient></defs><path d="${BRAND_MARK_OUTLINE}" stroke="url(#${id})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${
    BRAND_MARK_DOTS.map(([cx, cy, fill]) => `<circle cx="${cx}" cy="${cy}" r="${BRAND_MARK_RADIUS}" fill="${fill}"/>`).join('')
  }`;
}
