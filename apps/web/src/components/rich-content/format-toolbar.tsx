'use client';

import { type RefObject } from 'react';
import { applyFormat, type FormatKind } from './format';

/**
 * MEDIA-02G: the ONE formatting toolbar shared by the official, business and customer editors. It only rewrites the text of the textarea it is bound to,
 * using the closed content format; the server re-validates every submission. Labels are supplied by the caller so each surface keeps its own language.
 */
export const FORMAT_TOOLS: ReadonlyArray<readonly [FormatKind, string]> = [['heading', 'H'], ['bold', 'B'], ['italic', 'I'], ['bullet', '•'], ['numbered', '1.'], ['quote', '❝'], ['link', '🔗']];

export interface FormatToolbarLabels { formatting: string; heading: string; bold: string; italic: string; bullet: string; numbered: string; quote: string; link: string }

export function FormatToolbar({ area, value, onChange, labels, kinds, disabled }: {
  area: RefObject<HTMLTextAreaElement | null>; value: string; onChange: (next: string) => void; labels: FormatToolbarLabels; kinds?: readonly FormatKind[]; disabled?: boolean;
}) {
  const apply = (kind: FormatKind) => {
    const el = area.current; if (!el) return;
    const edit = applyFormat(value, el.selectionStart, el.selectionEnd, kind);
    onChange(edit.value);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(edit.selectionStart, edit.selectionEnd); });
  };
  return (
    <div role="toolbar" aria-label={labels.formatting} className="flex flex-wrap gap-1" data-testid="format-toolbar">
      {FORMAT_TOOLS.filter(([k]) => !kinds || kinds.includes(k)).map(([kind, glyph]) => (
        <button key={kind} type="button" disabled={disabled} aria-label={labels[kind]} title={labels[kind]} onClick={() => apply(kind)}
          className="min-h-9 min-w-9 rounded-md border border-neutral-300 px-2 text-sm">{glyph}</button>
      ))}
    </div>
  );
}
