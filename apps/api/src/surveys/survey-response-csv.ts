/**
 * SURVEYS-EXPORT-01: pure CSV rendering of completed survey responses. No I/O, no customer identity: a row carries only the short
 * opaque reference, the completion time, the source and the answers, exactly what the Responses list already shows.
 *
 * Spreadsheet safety: a text cell that starts with = + - @ tab or carriage return is prefixed with an apostrophe so Excel and
 * Sheets treat it as text, not as a formula (CSV injection). Every cell is quoted and embedded quotes are doubled (RFC 4180);
 * rows end with CRLF.
 */
export interface ExportAnswer { key: string; label: string; type: string; value: unknown; position: number }
export interface ExportRow { ref: string; completedAt: string; source: string; answers: ExportAnswer[] }

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number' && Number.isFinite(value)) return `"${String(value)}"`;
  const text = Array.isArray(value) ? value.map((v) => String(v)).join('; ') : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Question columns in survey order (first-seen position); duplicate labels are disambiguated with their key. */
export function questionColumns(rows: ExportRow[]): Array<{ key: string; header: string }> {
  const seen = new Map<string, { label: string; position: number }>();
  for (const row of rows) for (const a of row.answers) {
    const known = seen.get(a.key);
    if (!known || a.position < known.position) seen.set(a.key, { label: a.label, position: a.position });
  }
  const ordered = [...seen.entries()].sort((a, b) => a[1].position - b[1].position || (a[0] < b[0] ? -1 : 1));
  const labelCount = new Map<string, number>();
  for (const [, v] of ordered) labelCount.set(v.label, (labelCount.get(v.label) ?? 0) + 1);
  return ordered.map(([key, v]) => ({ key, header: (labelCount.get(v.label) ?? 0) > 1 ? `${v.label} (${key})` : v.label }));
}

export function responsesToCsv(rows: ExportRow[], fixedHeaders: { ref: string; completedAt: string; source: string }): { csv: string; columns: number } {
  const questions = questionColumns(rows);
  const header = [fixedHeaders.ref, fixedHeaders.completedAt, fixedHeaders.source, ...questions.map((q) => q.header)];
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    const byKey = new Map(row.answers.map((a) => [a.key, a.value]));
    lines.push([row.ref, row.completedAt, row.source, ...questions.map((q) => byKey.get(q.key))].map(csvCell).join(','));
  }
  return { csv: `${lines.join('\r\n')}\r\n`, columns: header.length };
}
