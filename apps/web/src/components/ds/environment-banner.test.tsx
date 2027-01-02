import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EnvironmentBanner } from './environment-banner';
import { isStagingEnvironment, stagingTitlePrefix } from '@/lib/environment-label';

describe('ENV-LABEL-01 environment label', () => {
  it('shows the banner on staging only', () => {
    const { rerender } = render(<EnvironmentBanner staging />);
    expect(screen.getByTestId('environment-banner').textContent).toContain('STAGING');
    rerender(<EnvironmentBanner staging={false} />);
    expect(screen.queryByTestId('environment-banner')).toBeNull();
  });
  it('is fail-closed: only the exact value "staging" counts', () => {
    expect(isStagingEnvironment('staging')).toBe(true);
    expect(isStagingEnvironment(' Staging ')).toBe(true);
    for (const v of [undefined, '', 'production', 'stag', 'true']) expect(isStagingEnvironment(v)).toBe(false);
    expect(stagingTitlePrefix(true)).toBe('[STAGING] ');
    expect(stagingTitlePrefix(false)).toBe('');
  });
});
