import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'react-qr-code';
import { buildEnrollmentPosterSvg, parseQrSvg } from './qr-print-template';
import { decodeImageData } from './qr-decode';
import { businessQrTarget } from './business-qr-target';

/**
 * QR-SCAN-REPAIR-02: decode the codes the application ACTUALLY generates (the dashboard's plain QR and the branded A6 poster's embedded QR), not a
 * fixture encoder, and prove the decoded value is the authoritative enrollment target. Simulated rendering only: this is not a print or screen-scan test.
 */
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJxciJ9.c2lnbmF0dXJlLWJ5dGVz';
const labels = { scanToJoin: 'Scan to join', scan: 'Scan', join: 'Join', earn: 'Earn', paymentMethods: 'Accepted payment methods', poweredBy: 'Powered by Tentaship' };

/** Rasterizes react-qr-code's module path (one "M x y l 1 0 0 1 -1 0 Z" unit cell per dark module) onto a white plate with the given quiet zone. */
function rasterize(pathD: string, modules: number, quiet: number, scale = 6) {
  const size = (modules + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (const m of pathD.matchAll(/M\s*(\d+)\s+(\d+)\s*l\s*1\s+0\s+0\s+1\s+-1\s+0\s*Z/g)) {
    const [x, y, w, h] = [Number(m[1]), Number(m[2]), 1, 1];
    for (let py = (y + quiet) * scale; py < (y + h + quiet) * scale; py++)
      for (let px = (x + quiet) * scale; px < (x + w + quiet) * scale; px++) {
        const i = (py * size + px) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
      }
  }
  return { data, size };
}
const qrOf = (value: string) => parseQrSvg(renderToStaticMarkup(createElement(QRCode, { value, size: 192 })))!;

describe('generated enrollment QR codes decode to the authoritative target', () => {
  it.each([
    ['plain branch join link', `https://app.example/loyalty/${TOKEN}`],
    ['plain feedback link (the dashboard also prints this form)', `https://app.example/feedback/${TOKEN}`],
  ])('%s', async (_name, url) => {
    const qr = qrOf(url);
    const { data, size } = rasterize(qr.pathD, qr.modules, 4);
    const decoded = await decodeImageData(data, size, size);
    expect(decoded).toBe(url);
    expect(businessQrTarget(decoded!)).toBe(`/loyalty/${TOKEN}`);
  });

  it('the branded A6 poster embeds the SAME payload with a quiet zone that still decodes (branch and business-wide variants)', async () => {
    for (const branchName of ['Main Street', null]) {
      const url = `https://app.example/loyalty/${TOKEN}`;
      const svg = buildEnrollmentPosterSvg({ qr: qrOf(url), businessName: 'Bad Café', branchName, businessWideLabel: 'All branches', labels });
      const vb = /viewBox="-4 -4 (\d+) (\d+)"[^>]*><path d="([^"]+)" fill="#111111"/.exec(svg);
      expect(vb).not.toBeNull();
      const modules = Number(vb![1]) - 8;
      const { data, size } = rasterize(vb![3]!, modules, 4);
      const decoded = await decodeImageData(data, size, size);
      expect(decoded).toBe(url);
      expect(businessQrTarget(decoded!)).toBe(`/loyalty/${TOKEN}`);
    }
  });

  it('a downscaled, noisy (low-quality) rendering still decodes; a destroyed one is rejected rather than misread', async () => {
    const url = `https://app.example/loyalty/${TOKEN}`;
    const qr = qrOf(url);
    const { data, size } = rasterize(qr.pathD, qr.modules, 4, 4);
    for (let i = 0; i < 30; i++) { const p = Math.floor(((i * 7919) % (size * size))) * 4; data[p] = data[p + 1] = data[p + 2] = i % 2 ? 0 : 255; }
    expect(await decodeImageData(data, size, size)).toBe(url);
    const blank = new Uint8ClampedArray(size * size * 4).fill(128);
    expect(await decodeImageData(blank, size, size)).toBeNull();
  });

  it('unrelated, foreign and credential-shaped QR content never produces a destination', () => {
    for (const text of ['hello', 'https://evil.example/', `https://evil.example/loyalty/${TOKEN}x/../../`, 'WIFI:S:x;T:WPA;P:y;;', 'cashier:user:secret', 'javascript:alert(1)', `//evil.example/loyalty/${TOKEN}/extra`]) {
      expect(businessQrTarget(text), text).toBeNull();
    }
  });
});
