import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'react-qr-code';
import { buildEnrollmentPosterSvg, escapeXml, fitLine, parseQrSvg, posterFilename, type EnrollmentPosterInput } from './qr-print-template';

const URL_ = 'https://example.test/loyalty/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig';
const qr = parseQrSvg(renderToStaticMarkup(createElement(QRCode, { value: URL_, size: 192 })))!;
const labels = { scanToJoin: 'Scan to join', scan: 'Scan', join: 'Join', earn: 'Earn', paymentMethods: 'Accepted payment methods', poweredBy: 'Powered by Tentaship' };
const base: EnrollmentPosterInput = { qr, businessName: 'Bad Café', branchName: 'Branch A', businessWideLabel: 'All branches', labels };

describe('parseQrSvg', () => {
  it('extracts a real vector QR from react-qr-code', () => {
    expect(qr).not.toBeNull();
    expect(qr.modules).toBeGreaterThanOrEqual(21);
    expect(qr.pathD).toMatch(/^M/);
  });
  it('rejects markup without a plain module path', () => {
    expect(parseQrSvg('<svg viewBox="0 0 21 21"><path d="M0 0<script>" fill="#000"/></svg>')).toBeNull();
    expect(parseQrSvg('<svg viewBox="0 0 21 20"><path d="M0 0h1" /></svg>')).toBeNull();
    expect(parseQrSvg('nothing')).toBeNull();
  });
});

describe('buildEnrollmentPosterSvg', () => {
  const svg = buildEnrollmentPosterSvg(base);
  it('is a physical A6 portrait document (105 x 148 mm)', () => {
    expect(svg).toContain('width="105mm"');
    expect(svg).toContain('height="148mm"');
    expect(svg).toContain('viewBox="0 0 105 148"');
  });
  it('contains the business, branch, instruction, steps and protected Tentaship text', () => {
    for (const s of ['Bad Café', 'Branch A', 'Scan to join', '1. Scan', '2. Join', '3. Earn', 'Powered by Tentaship']) expect(svg).toContain(s);
  });
  it('uses the business-wide designation for a universal code', () => {
    expect(buildEnrollmentPosterSvg({ ...base, branchName: null })).toContain('All branches');
  });
  it('keeps a 4-module quiet zone on a white plate and strong contrast', () => {
    expect(svg).toContain(`viewBox="-4 -4 ${qr.modules + 8} ${qr.modules + 8}"`);
    expect(svg).toContain('fill="#111111"');
  });
  it('requires no network, script or executable content', () => {
    expect(svg).not.toMatch(/<script|javascript:|onload=|onclick=|<foreignObject|<style|@import|xlink:href="https?:|href="https?:|url\(http/i);
  });
  it('escapes hostile business-controlled text everywhere', () => {
    const hostile = buildEnrollmentPosterSvg({ ...base, businessName: '<script>alert(1)</script>&"\'', branchName: '</text><image href="http://x/y"/>', programmeName: '<b onload=1>', paymentMethods: ['</text><script>'] });
    expect(hostile).not.toMatch(/<script|<image href="http|<b onload/);
    expect(hostile).toContain('&lt;script&gt;');
  });
  it('omits the payment section unless methods are explicitly provided, and never invents any', () => {
    expect(svg).not.toContain('Accepted payment methods');
    expect(svg).not.toMatch(/KNET|Visa|Mastercard|Cash|Card/);
    const withPay = buildEnrollmentPosterSvg({ ...base, paymentMethods: ['Cash', 'Card'] });
    expect(withPay).toContain('Accepted payment methods');
    expect(withPay).toContain('Cash · Card');
  });
  it('draws a monogram when there is no logo and ignores unsafe logo URIs', () => {
    expect(svg).not.toContain('<image');
    expect(svg).toContain('>B</text>');
    expect(buildEnrollmentPosterSvg({ ...base, logoDataUri: 'https://evil.test/x.png' })).not.toContain('<image');
    expect(buildEnrollmentPosterSvg({ ...base, logoDataUri: 'data:image/svg+xml;base64,PHN2Zz4=' })).not.toContain('<image');
    expect(buildEnrollmentPosterSvg({ ...base, logoDataUri: 'data:image/png;base64,iVBORw0KGgo=' })).toContain('<image href="data:image/png;base64,iVBORw0KGgo="');
  });
  it('renders Arabic content right-to-left', () => {
    const ar = buildEnrollmentPosterSvg({ ...base, businessName: 'مقهى جيد', branchName: 'الفرع أ', direction: 'rtl', labels: { ...labels, scanToJoin: 'امسح للانضمام' } });
    expect(ar).toContain('direction="rtl"');
    expect(ar).toContain('مقهى جيد');
    expect(ar).toContain('امسح للانضمام');
  });
  it('refuses a malformed QR vector', () => {
    expect(() => buildEnrollmentPosterSvg({ ...base, qr: { modules: 21, pathD: 'M0 0<script>' } })).toThrow();
    expect(() => buildEnrollmentPosterSvg({ ...base, qr: { modules: 5, pathD: 'M0 0h1v1z' } })).toThrow();
  });
  it('never overflows for very long names (shrinks, then truncates)', () => {
    const long = buildEnrollmentPosterSvg({ ...base, businessName: 'A'.repeat(200), branchName: 'B'.repeat(200) });
    expect(long).toContain('…');
    expect(long).not.toContain('A'.repeat(100));
  });
});

describe('helpers', () => {
  it('fitLine keeps short text and truncates long text', () => {
    expect(fitLine('Short', 90, 8, 4).text).toBe('Short');
    expect(fitLine('x'.repeat(300), 90, 8, 4).text.endsWith('…')).toBe(true);
  });
  it('escapeXml neutralises markup and control characters', () => {
    expect(escapeXml('<&>"\'\u0000')).toBe('&lt;&amp;&gt;&quot;&#39; ');
  });
  it('posterFilename is safe and meaningful, with fallbacks for non-latin names', () => {
    expect(posterFilename('Bad Café', 'Branch A')).toBe('bad-cafe-branch-a-join-qr-a6.svg');
    expect(posterFilename('مقهى', 'الفرع')).toBe('business-branch-join-qr-a6.svg');
    expect(posterFilename('Bad Café', null)).toBe('bad-cafe-all-branches-join-qr-a6.svg');
    expect(posterFilename('../../etc/passwd', 'x')).not.toMatch(/[/\\]/);
  });
});
