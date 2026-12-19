export const BACKUP_REF: RegExp;
export const TARGETS: string[];
export interface ResetArgs { mode: 'plan' | 'apply' | null; backupRef: string | null; confirm: string | null; target: string | null; keepReferencedAuthors: boolean }
export function parseArgs(argv: string[]): ResetArgs;
export function checkGuards(input: { args: ResetArgs; keepEmail: string | undefined; databaseName: string | undefined }): string;
export function q(s: string): string;
export interface Fk { child: string; parent: string; cols: string[]; pcols: string[] }
export function orderTables(tables: string[], fks: Array<{ child: string; parent: string }>): { ordered: string[]; cyclic: string[] };
export function closureSql(fk: Fk): string;
export function restoreTriggerSql(table: string, name: string, state: string): string;
