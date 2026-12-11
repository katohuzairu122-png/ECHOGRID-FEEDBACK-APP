import { describe, expect, it } from 'vitest';
import {
  APPEAL_DEADLINE_DAYS, APPEALABLE_NOTICE_KINDS, appealReviewerRole, BUSINESS_POST_REPORT_REASONS, REPORT_REASON_TO_POLICY, reportPriority, URGENT_REPORT_REASONS,
} from '@echo-grid-feedback/shared-types';
import { NETWORK_REASON_CODES } from '../db/schema/network-posts';

describe('community moderation vocabulary (01F/01G)', () => {
  it('every report reason maps to a real policy reason code or deliberately to none (other)', () => {
    for (const r of BUSINESS_POST_REPORT_REASONS) {
      const code = REPORT_REASON_TO_POLICY[r];
      if (r === 'other') expect(code).toBeNull(); else expect(NETWORK_REASON_CODES).toContain(code);
    }
  });
  it('only threat, scam and illegal content are urgent (matrix row 8)', () => {
    expect([...URGENT_REPORT_REASONS].sort()).toEqual(['illegal', 'scam', 'threat']);
    expect(reportPriority('threat')).toBe('urgent');
    expect(reportPriority('spam')).toBe('normal');
  });
  it('S1 or level 2 appeals need an administrator; the rest a moderator', () => {
    expect(appealReviewerRole('S1', 0)).toBe('administrator');
    expect(appealReviewerRole('S3', 2)).toBe('administrator');
    expect(appealReviewerRole('S2', 1)).toBe('moderator');
  });
  it('only rejection, removal and level changes are appealable, within 30 days (proposed)', () => {
    expect([...APPEALABLE_NOTICE_KINDS].sort()).toEqual(['level_change', 'post_removal', 'rejection']);
    expect(APPEAL_DEADLINE_DAYS).toBe(30);
  });
});
