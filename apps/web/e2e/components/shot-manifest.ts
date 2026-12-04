import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page, TestInfo } from '@playwright/test';

/**
 * OD-37 evidence: every screenshot is recorded with what it shows and how it was produced. `dataSource` is always a SYNTHETIC component fixture here
 * (static server-rendered markup, or a small hydrated bundle with stubbed actions): none of these is a deployed-environment screenshot.
 */
export interface ShotMeta {
  interfaceName: string;
  fixture: string;
  programmeType: string;
  template: string;
  language: string;
  theme: 'day' | 'night';
  dataSource: 'synthetic static component fixture' | 'synthetic hydrated component fixture (stubbed server actions)';
}
const DIR = process.env.TENTASHIP_SHOTS_DIR;
const COMMIT = process.env.TENTASHIP_COMMIT ?? 'UNKNOWN';

export async function shot(page: Page, info: TestInfo, meta: ShotMeta, opts: { fullPage?: boolean } = { fullPage: true }): Promise<void> {
  if (!DIR) return;
  mkdirSync(DIR, { recursive: true });
  const viewport = info.project.name;
  const slug = [meta.programmeType, meta.interfaceName, meta.template, meta.language, viewport, meta.theme].join('_').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const file = `${slug}.png`;
  await page.screenshot({ path: path.join(DIR, file), ...opts });
  const size = page.viewportSize();
  appendFileSync(path.join(DIR, 'manifest.jsonl'), `${JSON.stringify({ file, ...meta, viewport, viewportSize: size ? `${size.width}x${size.height}` : 'unknown', commit: COMMIT })}\n`);
}
