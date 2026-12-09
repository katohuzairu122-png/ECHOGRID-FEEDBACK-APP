import { describe, expect, it } from 'vitest';
import { csvCell, questionColumns, responsesToCsv, type ExportRow } from './survey-response-csv';

const H = { ref: 'reference', completedAt: 'completed_at', source: 'source' };
const row = (ref: string, answers: ExportRow['answers']): ExportRow => ({ ref, completedAt: '2026-12-09T10:00:00.000Z', source: 'qr', answers });
const ans = (key: string, label: string, value: unknown, position: number) => ({ key, label, type: 'text', value, position });

describe('SURVEYS-EXPORT-01 CSV rendering', () => {
  it('quotes every cell, doubles embedded quotes and keeps newlines inside the cell', () => {
    expect(csvCell('He said "hi"')).toBe('"He said ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('a,b')).toBe('"a,b"');
  });
  it('neutralises spreadsheet formulas in text cells', () => {
    for (const bad of ['=SUM(A1)', '+1+1', '-2+3', '@cmd', '\tTAB', '\rCR']) expect(csvCell(bad)).toBe(`"'${bad}"`);
    expect(csvCell('safe = text')).toBe('"safe = text"');
  });
  it('keeps real numbers as numbers (a negative rating is not a formula) and renders null as empty', () => {
    expect(csvCell(-3)).toBe('"-3"');
    expect(csvCell(4.5)).toBe('"4.5"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(undefined)).toBe('""');
  });
  it('joins multi-choice arrays and renders booleans', () => {
    expect(csvCell(['a', 'b'])).toBe('"a; b"');
    expect(csvCell(true)).toBe('"true"');
  });
  it('orders question columns by position and disambiguates duplicate labels', () => {
    const rows = [row('r1', [ans('q2', 'Comment', 'x', 2), ans('q1', 'Rating', 5, 1), ans('q3', 'Comment', 'y', 3)])];
    expect(questionColumns(rows)).toEqual([
      { key: 'q1', header: 'Rating' },
      { key: 'q2', header: 'Comment (q2)' },
      { key: 'q3', header: 'Comment (q3)' },
    ]);
  });
  it('renders a header and one CRLF-terminated line per response with blanks for unanswered questions', () => {
    const { csv, columns } = responsesToCsv([row('aaaa1111', [ans('q1', 'Rating', 5, 1)]), row('bbbb2222', [ans('q2', 'Why', '=evil', 2)])], H);
    expect(columns).toBe(5);
    expect(csv).toBe(
      '"reference","completed_at","source","Rating","Why"\r\n' +
        '"aaaa1111","2026-12-09T10:00:00.000Z","qr","5",""\r\n' +
        '"bbbb2222","2026-12-09T10:00:00.000Z","qr","","\'=evil"\r\n',
    );
  });
  it('exports a header only for an empty campaign', () => {
    expect(responsesToCsv([], H).csv).toBe('"reference","completed_at","source"\r\n');
  });
  it('never emits customer identity: only the fixed columns and answers appear', () => {
    const { csv } = responsesToCsv([row('aaaa1111', [ans('q1', 'Rating', 5, 1)])], H);
    expect(csv).not.toMatch(/customer|email|phone|name/i);
  });
});
