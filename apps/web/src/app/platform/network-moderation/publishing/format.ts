/** MEDIA-01C editor helpers: pure text transforms for the toolbar (inline markers and line prefixes of the closed content format). */
export type FormatKind = 'bold' | 'italic' | 'heading' | 'bullet' | 'numbered' | 'quote' | 'link';
export interface Edit { value: string; selectionStart: number; selectionEnd: number }

const prefixOf = (kind: FormatKind, index: number) => (kind === 'heading' ? '# ' : kind === 'bullet' ? '- ' : kind === 'quote' ? '> ' : `${index + 1}. `);

export function applyFormat(value: string, start: number, end: number, kind: FormatKind): Edit {
  if (kind === 'bold' || kind === 'italic') {
    const mark = kind === 'bold' ? '**' : '*';
    const chosen = value.slice(start, end) || (kind === 'bold' ? 'bold text' : 'italic text');
    const next = `${value.slice(0, start)}${mark}${chosen}${mark}${value.slice(end)}`;
    return { value: next, selectionStart: start + mark.length, selectionEnd: start + mark.length + chosen.length };
  }
  if (kind === 'link') {
    const label = value.slice(start, end) || 'link text';
    const insert = `[${label}](https://)`;
    const next = `${value.slice(0, start)}${insert}${value.slice(end)}`;
    const urlStart = start + label.length + 3;
    return { value: next, selectionStart: urlStart + 8, selectionEnd: urlStart + 8 };
  }
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  const nl = value.indexOf('\n', end);
  const lineEnd = nl === -1 ? value.length : nl;
  const block = value.slice(lineStart, lineEnd).split('\n');
  const strip = /^(#{1,2} |[-*] |\d{1,3}[.)] |> )/;
  const allHave = block.every((l) => l.startsWith(prefixOf(kind, 0).slice(0, 2)) && strip.test(l));
  const out = block.map((l, i) => (allHave ? l.replace(strip, '') : `${prefixOf(kind, i)}${l.replace(strip, '')}`)).join('\n');
  const next = `${value.slice(0, lineStart)}${out}${value.slice(lineEnd)}`;
  return { value: next, selectionStart: lineStart, selectionEnd: lineStart + out.length };
}
