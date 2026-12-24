import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HFR-11-R02 inventory guard: Community posts, comments and reactions never earn points or any other reward. The only award entry points are the survey
 * completion evaluation and the membership re-evaluation; the content routes and services must not reach the point services.
 */
const dir = __dirname;
const read = (name: string) => readFileSync(join(dir, name), 'utf8');

import { COMMUNITY_POINT_EARNING_SOURCES } from '../db/schema/community-points';

describe('no engagement rewards in Community content', () => {
  it('the award service exposes only survey completion and pending-membership re-evaluation', () => {
    const publicMethods = [...read('community-point-award.service.ts').matchAll(/^ {2}async (\w+)\(/gm)].map((m) => m[1]);
    expect(publicMethods).toEqual(['evaluateSurveyCompletion', 'reevaluatePendingMembership']);
  });

  it('the only earning source is survey completion', () => {
    expect([...COMMUNITY_POINT_EARNING_SOURCES]).toEqual(['survey_completion']);
  });

  it('content routes and services never import the point services', () => {
    const content = readdirSync(dir).filter((f) => /^community-(customer-posts|interactions?|feed|moderation|post)[\w-]*\.ts$/.test(f) && !f.endsWith('.test.ts'));
    expect(content.length).toBeGreaterThan(0);
    for (const file of content) expect(read(file), file).not.toMatch(/community-point-|CommunityPoint/);
  });
});
