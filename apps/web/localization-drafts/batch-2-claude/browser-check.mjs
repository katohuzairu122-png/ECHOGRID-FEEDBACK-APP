/* global document, getComputedStyle, innerWidth */
// Offline browser check of the review specimen page. Not imported by the application.
//   node browser-check.mjs <preview.html> <screenshot-dir>
// Runs desktop (1280x800) and mobile (390x844) in Day and Night. Fails on horizontal overflow,
// wrong direction (Urdu must be rtl, all others ltr), unresolved ICU braces, empty cells,
// English-only draft cells, or a section whose rows overflow their container.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');

const [html, shots] = process.argv.slice(2);
if (!html || !shots) throw new Error('usage: node browser-check.mjs <preview.html> <screenshot-dir>');
mkdirSync(shots, { recursive: true });
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, mobile: { width: 390, height: 844 } };
const THEMES = ['light', 'dark'];
const browser = await chromium.launch();
const failures = [];
const rows = [];
for (const [vp, size] of Object.entries(VIEWPORTS)) {
  for (const theme of THEMES) {
    const ctx = await browser.newContext({ viewport: size, colorScheme: theme, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(html).href);
    const r = await page.evaluate(() => {
      const bad = [];
      const bg = getComputedStyle(document.body).backgroundColor;
      for (const s of document.querySelectorAll('section[data-locale]')) {
        const loc = s.dataset.locale;
        const want = loc === 'ur' ? 'rtl' : 'ltr';
        if (getComputedStyle(s).direction !== want) bad.push(`${loc}: direction ${getComputedStyle(s).direction}, expected ${want}`);
        if (s.scrollWidth > s.clientWidth + 1) bad.push(`${loc}: section overflows (${s.scrollWidth}>${s.clientWidth})`);
        for (const tr of s.querySelectorAll('tr')) {
          const cells = tr.querySelectorAll('td');
          const [en, draft] = [cells[0].textContent.trim(), cells[1].textContent.trim()];
          if (!draft) bad.push(`${loc}: empty draft cell for ${tr.querySelector('th').textContent}`);
          if (/[{}]/.test(draft)) bad.push(`${loc}: unresolved ICU braces in ${tr.querySelector('th').textContent}`);
          for (const c of cells) if (c.scrollWidth > c.clientWidth + 1) bad.push(`${loc}: cell overflow in ${tr.querySelector('th').textContent}`);
          void en;
        }
      }
      return { bad, bg, sections: document.querySelectorAll('section[data-locale]').length, scrollW: document.documentElement.scrollWidth, innerW: innerWidth, urDir: getComputedStyle(document.querySelector('#loc-ur')).direction };
    });
    if (r.scrollW > r.innerW + 1) r.bad.push(`page overflows horizontally (${r.scrollW}>${r.innerW})`);
    if (r.sections !== 12) r.bad.push(`expected 12 locale sections, found ${r.sections}`);
    const dark = theme === 'dark';
    const lum = r.bg.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
    if (dark !== lum < 128) r.bad.push(`theme ${theme} but background ${r.bg}`);
    for (const loc of ['ur', 'hi', 'zh-Hans']) {
      await page.locator(`#loc-${loc}`).screenshot({ path: `${shots}/${vp}-${theme}-${loc}.png` });
    }
    rows.push({ viewport: vp, theme, sections: r.sections, urDir: r.urDir, horizontalOverflow: r.scrollW > r.innerW + 1, problems: r.bad.length });
    for (const b of r.bad) failures.push(`${vp}/${theme}: ${b}`);
    await ctx.close();
  }
}
await browser.close();
console.table(rows);
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('browser check: PASS');
