import { describe, expect, it } from 'vitest';
import { sweepAutomation } from './automation-sweep';

describe('CONT-14 automation sweep is dark by default', () => {
  it('does nothing (and never touches the database) unless AUTOMATION_ENABLED is exactly "true"', async () => {
    for (const v of [undefined, 'false', 'TRUE', '1', '']) {
      expect(await sweepAutomation({ AUTOMATION_ENABLED: v } as never)).toBeNull();
    }
  });
});
