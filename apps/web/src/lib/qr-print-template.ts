/**
 * QR-UX-04/05/06/07: the fixed A6 portrait enrollment display (105 x 148 mm), generated as ONE self-contained SVG document.
 * Pure and dependency-free: no network request, no script, no external font or image reference. Every business-controlled string is XML-escaped; a
 * logo is embedded only as a raster data URI (png/jpeg/webp, never SVG) and otherwise a safe monogram fallback is drawn. Payment methods are rendered
 * ONLY when the caller passes an explicit list; nothing is ever invented. The QR is drawn as vector with a 4-module quiet zone on a white plate.
 * This file draws a PUBLIC enrollment entry; it is not a credential, a payment authorization or proof of purchase.
 */
import { BRAND_MARK_VIEWBOX, brandMarkSvgBody } from './brand-mark';

export interface QrVector {
  /** Number of modules per side (react-qr-code's viewBox "0 0 n n"). */
  modules: number;
  /** The single dark-module path data (M/L/H/V/Z only). */
  pathD: string;
}

export interface EnrollmentPosterInput {
  qr: QrVector;
  businessName: string;
  /** Branch display name; null = business-wide (universal) code. */
  branchName: string | null;
  /** Localized label for a business-wide code, used when branchName is null. */
  businessWideLabel: string;
  programmeName?: string | null;
  programmeDescription?: string | null;
  /** Explicitly configured payment methods only. Empty/undefined omits the section. */
  paymentMethods?: readonly string[];
  /** Authorized raster logo as a data URI, or null for the monogram fallback. */
  logoDataUri?: string | null;
  direction?: 'ltr' | 'rtl';
  labels: { scanToJoin: string; scan: string; join: string; earn: string; paymentMethods: string; poweredBy: string };
}

export const POSTER_WIDTH_MM = 105;
export const POSTER_HEIGHT_MM = 148;

const PATH_D = /^[MLHVZmlhvz0-9\s.,-]+$/;
const LOGO_URI = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g;

export function escapeXml(value: string): string {
  return value
    .replace(CONTROL, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Reads the vector QR out of react-qr-code's SVG output; returns null for anything that is not a plain module path. */
export function parseQrSvg(markup: string): QrVector | null {
  const vb = /viewBox="0 0 (\d{1,3}) (\d{1,3})"/.exec(markup);
  if (!vb || vb[1] !== vb[2]) return null;
  const paths = [...markup.matchAll(/<path\b[^>]*\bd="([^"]*)"[^>]*>/g)];
  const dark = paths.find((m) => !/fill="#(?:fff(?:fff)?)"/i.test(m[0]));
  if (!dark || !dark[1] || !PATH_D.test(dark[1])) return null;
  return { modules: Number(vb[1]), pathD: dark[1] };
}

/** Fits one line: shrinks toward minSize, then truncates with an ellipsis. Width estimate is deliberately conservative (also for Arabic). */
export function fitLine(text: string, maxWidthMm: number, baseSize: number, minSize: number): { text: string; size: number } {
  const clean = text.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  const charW = 0.56;
  let size = Math.min(baseSize, maxWidthMm / Math.max(1, clean.length * charW));
  if (size >= minSize) return { text: clean, size: Number(size.toFixed(2)) };
  size = minSize;
  const maxChars = Math.max(1, Math.floor(maxWidthMm / (size * charW)) - 1);
  const chars = [...clean];
  return { text: chars.length > maxChars ? `${chars.slice(0, maxChars).join('').trimEnd()}…` : clean, size };
}

export function posterFilename(businessName: string, branchName: string | null): string {
  const slug = (v: string) => v.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const parts = [slug(businessName) || 'business', branchName === null ? 'all-branches' : slug(branchName) || 'branch'];
  return `${parts.join('-')}-join-qr-a6.svg`;
}

export function buildEnrollmentPosterSvg(input: EnrollmentPosterInput): string {
  if (!PATH_D.test(input.qr.pathD) || !Number.isInteger(input.qr.modules) || input.qr.modules < 17 || input.qr.modules > 177) {
    throw new Error('Invalid QR vector');
  }
  const rtl = input.direction === 'rtl';
  const W = POSTER_WIDTH_MM;
  const H = POSTER_HEIGHT_MM;
  const cx = W / 2;
  const dark = '#14302b';
  const gold = '#c9a96a';
  const font = "font-family=\"'Segoe UI','Noto Sans','Noto Naskh Arabic',Tahoma,Arial,sans-serif\"";
  const dirAttr = rtl ? ' direction="rtl"' : '';
  const text = (x: number, y: number, size: number, body: string, fill: string, extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" ${font}${dirAttr}${extra}>${escapeXml(body)}</text>`;

  const name = fitLine(input.businessName, 90, 8, 4.2);
  const branchLabel = fitLine(input.branchName === null ? input.businessWideLabel : input.branchName, 84, 4.4, 3);
  const programme = input.programmeName ? fitLine(input.programmeName, 88, 4, 2.8) : null;
  const description = !programme && input.programmeDescription ? fitLine(input.programmeDescription, 88, 3.2, 2.6) : null;
  const scanTo = fitLine(input.labels.scanToJoin, 88, 7.2, 4.5);
  const payments = (input.paymentMethods ?? []).map((m) => m.trim()).filter(Boolean).slice(0, 6);

  const logo = input.logoDataUri && LOGO_URI.test(input.logoDataUri) ? input.logoDataUri : null;
  const initial = escapeXml([...input.businessName.trim()][0]?.toUpperCase() ?? '•');
  const logoSvg = logo
    ? `<clipPath id="logoClip"><circle cx="${cx}" cy="15" r="9"/></clipPath><circle cx="${cx}" cy="15" r="9.6" fill="none" stroke="${gold}" stroke-width="0.4"/><image href="${logo}" x="${cx - 9}" y="6" width="18" height="18" preserveAspectRatio="xMidYMid slice" clip-path="url(#logoClip)"/>`
    : `<circle cx="${cx}" cy="15" r="9" fill="none" stroke="${gold}" stroke-width="0.5"/><text x="${cx}" y="19" font-size="11" fill="${gold}" text-anchor="middle" ${font}>${initial}</text>`;

  // QR plate: white square with an exact 4-module quiet zone around the symbol.
  const plate = 52;
  const n = input.qr.modules;
  const plateX = cx - plate / 2;
  const plateY = 66;
  const steps = [input.labels.scan, input.labels.join, input.labels.earn];
  const stepXs = [cx - 28, cx, cx + 28];
  const stepSvg = steps
    .map((s, i) => `${text(stepXs[i]!, 127, 3.4, `${i + 1}. ${fitLine(s, 24, 3.4, 2.4).text}`, dark)}`)
    .join('');

  const paymentSvg = payments.length
    ? text(cx, 134, 2.6, input.labels.paymentMethods, '#4a5a57') + text(cx, 138.2, 3, fitLine(payments.join(' · '), 90, 3, 2.2).text, dark, ' font-weight="600"')
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(`${name.text} ${scanTo.text}`)}">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<rect width="${W}" height="46" fill="${dark}"/>
${logoSvg}
${text(cx, 31, name.size, name.text, '#ffffff', ' font-weight="700"')}
${text(cx, 38.5, branchLabel.size, branchLabel.text, gold, ' font-weight="600"')}
${text(cx, 55, scanTo.size, scanTo.text, dark, ' font-weight="700"')}
${programme ? text(cx, 61, programme.size, programme.text, '#4a5a57') : ''}${description ? text(cx, 61, description.size, description.text, '#4a5a57') : ''}
<rect x="${plateX}" y="${plateY}" width="${plate}" height="${plate}" rx="2" fill="#ffffff" stroke="#d5dedc" stroke-width="0.3"/>
<svg x="${plateX}" y="${plateY}" width="${plate}" height="${plate}" viewBox="${-4} ${-4} ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path d="${input.qr.pathD}" fill="#111111"/></svg>
${stepSvg}
${paymentSvg}
<rect y="${H - 8}" width="${W}" height="8" fill="${dark}"/>
<svg x="6" y="${H - 7}" width="6" height="6" viewBox="${BRAND_MARK_VIEWBOX}" fill="none" aria-hidden="true">${brandMarkSvgBody('tentaship-poster-mark')}</svg>
${text(cx, H - 3, 2.8, input.labels.poweredBy, '#ffffff', ' letter-spacing="0.2"')}
</svg>
`;
}
