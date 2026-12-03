import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimezoneSelect } from './timezone-select';

describe('TimezoneSelect', () => {
  it('lists IANA zones, keeps the stored value and submits it under the field name', () => {
    render(
      <form data-testid="f">
        <TimezoneSelect id="tz" name="timezone" defaultValue="Africa/Kampala" searchLabel="Search" />
      </form>,
    );
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('Africa/Kampala');
    expect(select.name).toBe('timezone');
    expect(Array.from(select.options).some((o) => o.value === 'Europe/London')).toBe(true);
  });
  it('filters the list by search text but keeps the selected zone', async () => {
    render(<TimezoneSelect id="tz" name="timezone" defaultValue="UTC" searchLabel="Search" />);
    await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Search' }), 'tokyo');
    const values = Array.from((screen.getByRole('combobox') as HTMLSelectElement).options).map((o) => o.value);
    expect(values).toContain('Asia/Tokyo');
    expect(values).toContain('UTC');
    expect(values).not.toContain('Europe/London');
  });
  it('keeps a stored value outside the runtime list selectable', () => {
    render(<TimezoneSelect id="tz" name="timezone" defaultValue="Custom/Zone" searchLabel="Search" />);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('Custom/Zone');
  });
});
