import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BRAND_MARK_DOTS, BRAND_MARK_OUTLINE, BRAND_MARK_RADIUS, BRAND_MARK_VIEWBOX, brandMarkSvgBody } from '@/lib/brand-mark';
import { PwaIconMark } from '@/lib/pwa-icon-mark';
import { buildEnrollmentPosterSvg } from '@/lib/qr-print-template';
import { LogoMark } from './logo';

describe('GLOBAL-LOGO: transparent platform mark', () => {
  it('preserves the outline, protected palette and dot positions without any board or connectors', () => {
    const { container } = render(<><LogoMark size={24} /><LogoMark size={40} /></>);
    for (const mark of container.querySelectorAll('svg')) {
      expect(mark).toHaveAttribute('viewBox', '0 0 40 40');
      expect(mark).toHaveAttribute('fill', 'none');
      expect(mark.querySelectorAll('path')).toHaveLength(1);
      expect(mark.querySelector('path')).toHaveAttribute('d', BRAND_MARK_OUTLINE);
      expect(mark.querySelectorAll('line, rect, image, filter')).toHaveLength(0);
      expect(Array.from(mark.querySelectorAll('circle'), (circle) =>
        ['cx', 'cy', 'r', 'fill'].map((prop) => circle.getAttribute(prop))))
        .toEqual(BRAND_MARK_DOTS.map(([cx, cy, color]) => [String(cx), String(cy), String(BRAND_MARK_RADIUS), color]));
    }
  });

  it('keeps the downloadable SVG in sync with the original vector geometry', () => {
    const svg = readFileSync('public/brand/tentaship-mark.svg', 'utf8').trim();
    expect(svg).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BRAND_MARK_VIEWBOX}" fill="none">${brandMarkSvgBody('tentaship-mark')}</svg>`);
  });

  it('preserves the existing safe zone and flattens the canvas only for Apple touch icons', () => {
    const { container } = render(<><PwaIconMark canvasSize={192} /><PwaIconMark canvasSize={180} apple /></>);
    const [pwa, apple] = [...container.querySelectorAll('div')];
    expect(pwa).toHaveStyle({ background: 'transparent' });
    expect(pwa?.querySelector('svg')).toHaveAttribute('width', '115');
    expect(apple).toHaveStyle({ background: '#031824' });
    expect(apple?.querySelector('svg')).toHaveAttribute('width', '120');
  });

  it('places the trusted mark in the print footer, leaving the shop identity, QR payload and quiet zone alone', () => {
    const pathD = 'M0 0H1V1H0Z';
    const poster = buildEnrollmentPosterSvg({
      qr: { modules: 29, pathD }, businessName: 'Roji Coffee', branchName: 'Central', businessWideLabel: 'All branches',
      labels: { scanToJoin: 'Scan to join', scan: 'Scan', join: 'Join', earn: 'Earn', paymentMethods: 'Payment methods', poweredBy: 'Powered by Tentaship' },
    });
    expect(poster).toContain('<svg x="6" y="141" width="6" height="6" viewBox="0 0 40 40" fill="none"');
    expect(poster).toContain(brandMarkSvgBody('tentaship-poster-mark'));
    expect(poster).toContain(`viewBox="-4 -4 37 37" shape-rendering="crispEdges"><path d="${pathD}" fill="#111111"/>`);
    expect(poster).toContain('Roji Coffee');
  });
});
