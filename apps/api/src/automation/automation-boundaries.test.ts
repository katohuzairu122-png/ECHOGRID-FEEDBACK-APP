import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateWorkflow, WORKFLOW_TRIGGERS, type WorkflowDefinition } from './workflow-definition';

/**
 * NGMP-05 architectural guards for the automation engine. The engine is tenant-scoped (one business, its own customers) and can never publish,
 * post, or reach another tenant or the platform. These tests fail if a later change widens that, so a platform or publishing action cannot be
 * added by accident; widening needs an explicit Owner decision and a reviewed change to this guard.
 */
const here = dirname(fileURLToPath(import.meta.url));
const source = (name: string) => readFileSync(join(here, name), 'utf8');
const productionFiles = readdirSync(here).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const base: WorkflowDefinition = { version: 1, trigger: 'customer_enrolled', maxRunsPerCustomer: 1, steps: [{ id: 'a', type: 'action', action: 'add_tag', tag: 'vip' }] };

describe('automation engine boundaries (NGMP-05)', () => {
  it('the action allowlist is exactly the tenant-scoped customer actions; there is no publish, post, announce, webhook or platform action', () => {
    const accepted = ['send_message', 'grant_bonus_points', 'grant_bonus_stamps', 'issue_reward', 'add_tag', 'remove_tag'];
    const text = source('workflow-definition.ts');
    const block = text.slice(text.indexOf('export type ActionStep ='), text.indexOf('export type WorkflowStep'));
    const declared = [...block.matchAll(/action: ((?:'[a-z_]+'(?: \| )?)+)/g)].flatMap((m) => [...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!));
    expect([...new Set(declared)].sort()).toEqual([...accepted].sort());
    for (const action of ['publish_post', 'publish_announcement', 'create_announcement', 'post_to_community', 'http_request', 'webhook', 'platform_notice', 'run_script']) {
      expect(() => validateWorkflow({ ...base, steps: [{ id: 'x', type: 'action', action } as never] })).toThrow();
    }
  });

  it('triggers are customer events of the business; no platform trigger can be defined', () => {
    for (const t of ['business_registered', 'verification_submitted', 'report_submitted', 'announcement_published', 'platform_event']) {
      expect(WORKFLOW_TRIGGERS as readonly string[]).not.toContain(t);
      expect(() => validateWorkflow({ ...base, trigger: t as never })).toThrow('unknown trigger');
    }
  });

  it('the engine never imports the official publishing, Community or platform modules', () => {
    for (const file of productionFiles) {
      const imports = [...source(file).matchAll(/from '(\.\.\/[^']+)'/g)].map((m) => m[1]!);
      for (const target of imports) {
        expect(target, `${file} imports ${target}`).not.toMatch(/\/(network|community|platform|drops|shuffle|sponsors)(\/|$)/);
      }
    }
  });

  it('every persisted automation query is keyed by the business id', () => {
    const service = source('automation.service.ts');
    for (const op of ['list', 'getWorkflow', 'enable', 'pause', 'archive', 'cancelRun', 'listRuns', 'stepsOf']) {
      const m = service.match(new RegExp(`async ${op}\\(([^)]*)\\)`));
      expect(m, op).not.toBeNull();
      expect(m![1], op).toMatch(/^businessId: string/);
    }
  });
});
