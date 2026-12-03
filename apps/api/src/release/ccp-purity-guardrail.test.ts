import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CCP-19 guardrail. The Competitive Capability modules are PURE decision logic: no clock, randomness, network, database, environment,
 * logging or floating-point money. This test reads their source (comments and string literals stripped) and fails if any of that appears,
 * so a later edit cannot quietly turn a pure module into one that performs I/O or loses exactness. It is deliberately a source check: the
 * behavioural guarantees live in each module's own tests.
 *
 * Modules that are not on this branch yet are skipped; the REQUIRED list must always exist.
 */
const root = resolve(__dirname, '..');
const REQUIRED = [
  'customer-intelligence/rfm.ts',
  'automation/workflow-definition.ts',
  'loyalty/card-design/card-design.ts',
  'communications/delivery-gate.ts',
  'entitlements/entitlement-gate.ts',
  'money/money-display.ts',
  'sandbox/sandbox-guard.ts',
];
const OPTIONAL = ['communications/campaign.ts', 'automation/automation-runner.ts', 'loyalty/promotions/promotion.ts', 'loyalty/promotions/promotion-stacking.ts', 'cashier-scan/scan-flow.ts', 'integrations-centre/integration-registry.ts', 'analytics-aggregate/privacy-aggregate.ts', 'analytics-aggregate/loyalty-analytics.ts', 'analytics-aggregate/business-day-window.ts', 'automation/automation-events.ts', 'sandbox/sandbox-database.ts', 'automation/automation-ingest-policy.ts'];

const FORBIDDEN: ReadonlyArray<readonly [string, RegExp]> = [
  ['floating-point money parsing', /\bparseFloat\s*\(/],
  ['floating-point money formatting', /\.toFixed\s*\(/],
  ['network call', /\b(fetch|XMLHttpRequest|WebSocket)\b\s*\(?/],
  ['environment read', /\bprocess\.env\b/],
  ['wall clock', /\bDate\.now\s*\(|\bnew Date\s*\(\s*\)|\bperformance\.now\s*\(/],
  ['randomness', /\bMath\.random\s*\(|\bcrypto\.(getRandomValues|randomUUID)\b/],
  ['logging', /\bconsole\.\w+\s*\(/],
  ['timers', /\b(setTimeout|setInterval)\s*\(/],
];
const FORBIDDEN_IMPORT = /from\s+['"](?:node:|drizzle-orm|hono|pg|postgres|@neondatabase|\.\.?\/(?:.*\/)?(?:db|repositories|middleware)\b)/;

const stripCommentsAndStrings = (src: string): string =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, '""');

const importsOf = (src: string): string[] => src.match(/^\s*(?:import|export)\s[^;]*from\s+['"][^'"]+['"]/gm) ?? [];

describe('CCP purity guardrail', () => {
  it('every required module exists', () => {
    for (const f of REQUIRED) expect(existsSync(resolve(root, f)), f).toBe(true);
  });

  for (const f of [...REQUIRED, ...OPTIONAL]) {
    const path = resolve(root, f);
    if (!existsSync(path)) continue;
    const raw = readFileSync(path, 'utf8');
    const code = stripCommentsAndStrings(raw);

    it(`${f} has no clock, network, environment, randomness, logging or float money`, () => {
      for (const [label, re] of FORBIDDEN) expect(re.test(code), `${f}: ${label}`).toBe(false);
    });

    it(`${f} imports nothing that performs I/O`, () => {
      for (const line of importsOf(raw)) expect(FORBIDDEN_IMPORT.test(line), `${f}: ${line.trim()}`).toBe(false);
    });
  }

  it('the guard itself catches a violation (negative control)', () => {
    const bad = stripCommentsAndStrings('const t = Date.now(); const x = parseFloat("1.5"); fetch(u);');
    expect(FORBIDDEN.filter(([, re]) => re.test(bad)).map(([l]) => l)).toEqual(['floating-point money parsing', 'network call', 'wall clock']);
    expect(FORBIDDEN_IMPORT.test("import { db } from '../db/client';")).toBe(true);
    expect(FORBIDDEN_IMPORT.test("import { toMilli } from '../loyalty/money-storage';")).toBe(false);
  });
});
