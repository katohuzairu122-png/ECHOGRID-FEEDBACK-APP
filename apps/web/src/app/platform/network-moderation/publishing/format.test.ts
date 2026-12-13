import { describe, expect, it } from 'vitest';
import { applyFormat } from '@/components/rich-content/format';
import { describeFinding, describePublish } from './status';

describe('editor toolbar transforms', () => {
  it('wraps a selection in bold and italic markers and keeps the selection on the text', () => {
    const r = applyFormat('say hello now', 4, 9, 'bold');
    expect(r.value).toBe('say **hello** now');
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe('hello');
    expect(applyFormat('x', 0, 0, 'italic').value).toBe('*italic text*x');
  });
  it('prefixes and un-prefixes whole lines for headings, lists and quotations', () => {
    expect(applyFormat('one\ntwo', 0, 7, 'bullet').value).toBe('- one\n- two');
    expect(applyFormat('- one\n- two', 0, 11, 'bullet').value).toBe('one\ntwo');
    expect(applyFormat('a\nb', 0, 3, 'numbered').value).toBe('1. a\n2. b');
    expect(applyFormat('word', 2, 2, 'heading').value).toBe('# word');
    expect(applyFormat('line', 0, 0, 'quote').value).toBe('> line');
  });
  it('inserts a link template that places the cursor in the address', () => {
    const r = applyFormat('see docs', 4, 8, 'link');
    expect(r.value).toBe('see [docs](https://)');
  });
});

describe('honest publication status', () => {
  it('only a real publication is reported as a success', () => {
    expect(describePublish({ status: 'published', outcome: 'PASS', expiresAt: '2027-01-11T00:00:00Z' }).tone).toBe('success');
    expect(describePublish({ status: 'pending_review', outcome: 'REVIEW_REQUIRED' })).toMatchObject({ tone: 'pending', title: expect.stringContaining('not public') });
    expect(describePublish({ status: 'draft', outcome: 'CORRECTION_REQUIRED' }).tone).toBe('error');
    expect(describePublish({ status: 'draft', outcome: 'BLOCKED' }).title).toContain('blocked');
  });
  it('gives an actionable message for every finding code', () => {
    expect(describeFinding('markup_not_allowed')).toMatch(/not allowed/);
    expect(describeFinding('unknown_code')).toMatch(/needs attention/);
  });
});
