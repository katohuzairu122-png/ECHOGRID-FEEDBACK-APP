import type { Page } from '@playwright/test';

export interface PageMetrics {
  route: string;
  width: number;
  theme: string;
  overflow: number;
  overlaps: number;
  overlapDetail: string[];
  smallTargets: number;
  headerHeight: number;
  metricPanelHeight: number;
  shortcuts: number;
  rawKeys: string[];
  navLinks: string[];
  navBackgroundLuminance: number | null;
  pageBackgroundLuminance: number | null;
  firstScreenControls: number;
  headerTitle: string;
  headerText: string;
  backControls: number;
  textBackLinks: number;
  visibleH1: string[];
  headerControls: number;
}

/** One in-page measurement. Geometry AND content quality signals; geometry alone is never treated as proof of a professional interface. */
export function measure(
  page: Page,
  route: string,
  width: number,
  theme: string,
): Promise<PageMetrics> {
  return page.evaluate(
    ({ route, width, theme }) => {
      // Content of a CLOSED disclosure is not shown (Chromium keeps boxes for it, so the rects must not be counted).
      const hiddenByDisclosure = (e: Element) => {
        const d = e.closest('details:not([open])');
        return Boolean(d) && !e.closest('summary');
      };
      const vis = (e: Element) =>
        e.getClientRects().length > 0 &&
        getComputedStyle(e).visibility !== 'hidden' &&
        !hiddenByDisclosure(e);
      const lum = (c: string): number | null => {
        const m = c.match(/\d+(\.\d+)?/g);
        if (!m || (m[3] !== undefined && Number(m[3]) === 0)) return null;
        const [r, g, b] = m.slice(0, 3).map(Number) as [number, number, number];
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      };
      const controls = [
        ...document.querySelectorAll(
          'a[href], button, select, input:not([type=hidden]), [role=button]',
        ),
      ].filter(vis);
      const layer = (e: Element) => {
        for (let n: Element | null = e; n; n = n.parentElement) {
          const p = getComputedStyle(n).position;
          if (p === 'fixed' || p === 'sticky') return n;
        }
        return document.body;
      };
      let overlaps = 0;
      const overlapDetail: string[] = [];
      const rects = controls
        .map((e) => ({ e, r: e.getBoundingClientRect(), l: layer(e) }))
        .filter((x) => x.r.width > 0 && x.r.height > 0);
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!,
            b = rects[j]!;
          if (a.l !== b.l || a.e.contains(b.e) || b.e.contains(a.e)) continue;
          if (
            a.r.left < b.r.right - 1 &&
            b.r.left < a.r.right - 1 &&
            a.r.top < b.r.bottom - 1 &&
            b.r.top < a.r.bottom - 1
          ) {
            overlaps++;
            if (overlapDetail.length < 4)
              overlapDetail.push(
                a.e.tagName +
                  ':' +
                  (a.e.textContent ?? '').trim().slice(0, 20) +
                  ' x ' +
                  b.e.tagName +
                  ':' +
                  (b.e.textContent ?? '').trim().slice(0, 20),
              );
          }
        }
      const header = document.querySelector('header[class*="context"]');
      const panel = document.querySelector(
        '[data-testid="metrics"], [data-metric-panel], [class*="metricGrid"]',
      );
      const nav =
        document.querySelector('nav[class*="bottomNav"]') ?? document.querySelector('aside');
      const text = document.body.innerText;
      const rawKeys = [
        ...new Set(text.match(/\b[a-z][A-Za-z0-9]*(?:\.[a-zA-Z][A-Za-z0-9]*){2,}\b/g) ?? []),
      ]
        .filter((k) => !/\.(com|org|net|test|uk|io)$/.test(k) && !/^\d/.test(k))
        .slice(0, 10);
      return {
        route,
        width,
        theme,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        overlaps,
        overlapDetail,
        smallTargets: rects.filter(
          (x) => x.r.height < 43 && x.r.top < window.innerHeight && !/^(A)$/.test(x.e.tagName),
        ).length,
        headerHeight: header ? Math.round(header.getBoundingClientRect().height) : 0,
        metricPanelHeight: panel ? Math.round(panel.getBoundingClientRect().height) : 0,
        shortcuts: document.querySelectorAll('main a[href^="/dashboard"]').length,
        rawKeys,
        navLinks: [...document.querySelectorAll('nav a')]
          .filter(vis)
          .map((a) => a.getAttribute('href') ?? ''),
        navBackgroundLuminance: nav ? lum(getComputedStyle(nav).backgroundColor) : null,
        pageBackgroundLuminance: lum(getComputedStyle(document.body).backgroundColor),
        headerTitle: (
          document.querySelector('[data-testid="context-title"]')?.textContent ?? ''
        ).trim(),
        headerText: header ? (header as HTMLElement).innerText.trim().replace(/\s+/g, ' ') : '',
        backControls: document.querySelectorAll('[data-testid="back-button"]').length,
        textBackLinks: [...document.querySelectorAll('main a, main button')].filter(
          (e) => vis(e) && /^\s*(back)\s*$/i.test(e.textContent ?? ''),
        ).length,
        visibleH1: [...document.querySelectorAll('main h1')]
          .filter(
            (e) =>
              vis(e) && e.getBoundingClientRect().width > 2 && e.getBoundingClientRect().height > 2,
          )
          .map((e) => (e.textContent ?? '').trim()),
        headerControls: header
          ? [...header.querySelectorAll('a, button, select')].filter(vis).length
          : 0,
        firstScreenControls: rects.filter((x) => x.r.top < window.innerHeight && x.r.bottom > 0)
          .length,
      };
    },
    { route, width, theme },
  );
}
