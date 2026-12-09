// Offline review specimen page for the 12 draft locales. Not imported by the application.
//   node preview.mjs <out.html>   write a self-contained page (Day/Night, per-locale dir, ICU specimens)
// Specimens only: drafts are unpublished and not linguistically reviewed.
import { readFileSync, writeFileSync } from 'node:fs';

export const LOCALES = ['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans'];
const RTL = new Set(['ur']);
const here = new URL('./', import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, here), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SPECIMEN = { email: 'user@example.test', remaining: 7, percent: 40, count: 3, total: 12, done: 5, name: 'Specimen', date: '2026-12-09', points: 120, version: '1.0', business: 'Specimen', branch: 'Specimen', n: 3 };

// Minimal ICU renderer for specimens: {arg} and {arg, plural, one {..} few {..} many {..} other {..}}.
function block(s, i) { let d = 0; for (let j = i; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return j; } return s.length - 1; }
export function render(s, n = 3) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '{') { out += s[i]; continue; }
    const end = block(s, i);
    const inner = s.slice(i + 1, end);
    const m = /^\s*(\w+)\s*,\s*(plural|select)\s*,\s*([\s\S]*)$/.exec(inner);
    if (!m) out += String(SPECIMEN[inner.trim()] ?? inner.trim());
    else {
      const cats = {};
      for (let k = 0; k < m[3].length; k++) {
        const c = /^\s*(=?\w+)\s*\{/.exec(m[3].slice(k));
        if (!c) break;
        const open = k + c[0].length - 1, close = block(m[3], open);
        cats[c[1]] = m[3].slice(open + 1, close); k = close;
      }
      const body = cats[`=${n}`] ?? cats.other ?? Object.values(cats)[0] ?? '';
      out += render(body.replace(/#/g, String(n)), n);
    }
    i = end;
  }
  return out;
}

export function pickKeys(source) {
  const byNs = {};
  for (const k of Object.keys(source)) (byNs[k.split('.')[0]] ??= []).push(k);
  const keys = [];
  for (const list of Object.values(byNs)) {
    const sorted = [...list].sort();
    const longest = [...list].sort((a, b) => source[b].length - source[a].length).slice(0, 3);
    const icu = sorted.filter((k) => /[{#]/.test(source[k])).slice(0, 3);
    const even = sorted.filter((_, i) => i % Math.ceil(sorted.length / 4) === 0);
    keys.push(...new Set([...longest, ...icu, ...even]));
  }
  return keys;
}

export function build() {
  const source = read('source.en.json');
  const keys = pickKeys(source);
  const sections = LOCALES.map((loc) => {
    const d = read(`${loc}.json`);
    const dir = RTL.has(loc) ? 'rtl' : 'ltr';
    const rows = keys.map((k) => `<tr><th scope="row"><bdi dir="ltr">${esc(k)}</bdi></th><td lang="en" dir="ltr">${esc(render(source[k]))}</td><td>${esc(render(d[k]))}</td></tr>`).join('');
    return `<section id="loc-${loc}" data-locale="${loc}" lang="${loc}" dir="${dir}"><h2>${loc} <small>(${dir})</small></h2><table><tbody>${rows}</tbody></table></section>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tentaship · Part B offline translation review</title>
<style>
:root{--bg:#fff;--fg:#14202e;--muted:#5a6878;--card:#f4f7fb;--line:#d5dde7}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#0f1722;--fg:#e8eef5;--muted:#9fb0c2;--card:#18222f;--line:#2b3a4b}}
:root[data-theme=dark]{--bg:#0f1722;--fg:#e8eef5;--muted:#9fb0c2;--card:#18222f;--line:#2b3a4b}
*{box-sizing:border-box}body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,"Noto Sans","Noto Sans Devanagari","Noto Sans Bengali","Noto Sans Arabic","Noto Naskh Arabic","Noto Sans CJK SC",sans-serif;overflow-wrap:anywhere}
h1{font-size:20px}h2{font-size:17px;margin:0 0 8px}small{color:var(--muted)}p.note{color:var(--muted)}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;margin:0 0 16px}
table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border-top:1px solid var(--line);padding:6px 8px;vertical-align:top;text-align:start}
th{width:28%;font-weight:500;color:var(--muted);font-size:12px}
@media (max-width:640px){tr{display:block;border-top:1px solid var(--line);padding:6px 0}th,td{display:block;width:auto;border:0;padding:2px 0}}
</style>
<main><h1>Tentaship · Part B offline translation review</h1><p class="note">Offline specimens only: unpublished, not selectable, not linguistically reviewed. ICU arguments are replaced by specimen values. Each row shows the English source and the draft.</p>${sections.join('')}</main></html>`;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  if (!process.argv[2]) throw new Error('usage: node preview.mjs <out.html>');
  writeFileSync(process.argv[2], build());
  console.log(`wrote ${process.argv[2]}`);
}
