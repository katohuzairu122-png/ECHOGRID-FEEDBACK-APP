import { describe, expect, it } from 'vitest';
import { validateProfileContent } from './profile-content';
import { computeProfileDigest } from './profile-digest';
import { validateProfilePresentation } from './profile-presentation';

const ID = '3f0c1b2a-8d4e-4f6a-9b1c-2d3e4f5a6b7c';
const base = { translations: [{ locale: 'en', displayName: 'Blue Cafe', summary: 'Coffee', description: 'Family run.' }], locations: [{ kind: 'place', label: 'Main', city: 'Leeds', countryCode: 'GB' }] };

describe('A11 profile presentation', () => {
  it('accepts empty or absent presentation and stores nothing', () => {
    const r = validateProfileContent({ ...base });
    expect(r.ok && r.content.presentation).toBeNull();
    const e = validateProfileContent({ ...base, presentation: { hours: [], social: [] } });
    expect(e.ok && e.content.presentation).toBeNull();
  });

  it('keeps every pre-A11 digest unchanged and changes the digest when a presentation field is added', async () => {
    const a = validateProfileContent({ ...base });
    const b = validateProfileContent({ ...base, presentation: { contact: { phone: '+441134960000' } } });
    if (!a.ok || !b.ok) throw new Error('invalid fixture');
    const withNull = await computeProfileDigest({ ...a.content, presentation: null });
    expect(await computeProfileDigest(a.content)).toBe(withNull);
    expect(await computeProfileDigest(b.content)).not.toBe(withNull);
  });

  it('normalizes hours, sorts days and refuses bad times, duplicates, overlap and closed days with times', () => {
    const ok = validateProfilePresentation({ hours: [{ day: 'tue', intervals: [{ open: '14:00', close: '18:00' }, { open: '09:00', close: '12:00' }] }, { day: 'mon', closed: true }] });
    expect(ok.ok && ok.value.hours.map((h) => h.day)).toEqual(['mon', 'tue']);
    expect(ok.ok && ok.value.hours[1]!.intervals[0]!.open).toBe('09:00');
    for (const hours of [
      [{ day: 'mon', intervals: [{ open: '18:00', close: '09:00' }] }],
      [{ day: 'mon', intervals: [{ open: '9:00', close: '17:00' }] }],
      [{ day: 'mon', intervals: [{ open: '09:00', close: '12:00' }] }, { day: 'mon', closed: true }],
      [{ day: 'mon', intervals: [{ open: '09:00', close: '13:00' }, { open: '12:00', close: '18:00' }] }],
      [{ day: 'mon', closed: true, intervals: [{ open: '09:00', close: '10:00' }] }],
      [{ day: 'someday', closed: true }],
    ]) expect(validateProfilePresentation({ hours }).ok).toBe(false);
  });

  it('accepts closing at midnight without allowing overlapping hours or zero duration', () => {
    expect(validateProfilePresentation({ hours: [{ day: 'mon', intervals: [{ open: '05:00', close: '00:00' }] }] }).ok).toBe(true);
    expect(validateProfilePresentation({ hours: [{ day: 'mon', intervals: [{ open: '00:00', close: '00:00' }] }] }).ok).toBe(false);
    expect(validateProfilePresentation({ hours: [{ day: 'mon', intervals: [{ open: '05:00', close: '00:00' }, { open: '18:00', close: '20:00' }] }] }).ok).toBe(false);
  });

  it('binds each social platform to its own hosts and normalizes the link', () => {
    const ok = validateProfilePresentation({ social: [{ platform: 'instagram', url: 'https://www.instagram.com/bluecafe/?utm_source=x' }] });
    expect(ok.ok && ok.value.social[0]!.url).toBe('https://www.instagram.com/bluecafe/');
    for (const social of [
      [{ platform: 'instagram', url: 'https://evil.example.com/instagram.com' }],
      [{ platform: 'instagram', url: 'https://notinstagram.com/x' }],
      [{ platform: 'instagram', url: 'http://instagram.com/x' }],
      [{ platform: 'myspace', url: 'https://myspace.com/x' }],
      [{ platform: 'x', url: 'https://x.com/a' }, { platform: 'x', url: 'https://x.com/b' }],
    ]) expect(validateProfilePresentation({ social }).ok).toBe(false);
  });

  it('publishes contact only in strict shapes', () => {
    const ok = validateProfilePresentation({ contact: { email: ' Hello@Blue.Example ', phone: '+44 (113) 496-0000' } });
    expect(ok.ok && ok.value.contact).toEqual({ email: 'hello@blue.example', phone: '+441134960000' });
    expect(validateProfilePresentation({ contact: { email: 'not an email' } }).ok).toBe(false);
    expect(validateProfilePresentation({ contact: { phone: '0113 496 0000' } }).ok).toBe(false);
  });

  it('accepts logo and cover only as registry ids, never URLs', () => {
    expect(validateProfilePresentation({ logoAssetId: ID, coverAssetId: ID }).ok).toBe(true);
    expect(validateProfilePresentation({ logoAssetId: 'https://cdn.example.com/a.png' }).ok).toBe(false);
    expect(validateProfilePresentation({ coverAssetId: 'data:image/png;base64,AAAA' }).ok).toBe(false);
  });

  it('publishProgramme is an explicit boolean and defaults to false', () => {
    const d = validateProfilePresentation({});
    expect(d.ok && d.value.publishProgramme).toBe(false);
    expect(validateProfilePresentation({ publishProgramme: 'yes' as never }).ok).toBe(false);
    const on = validateProfilePresentation({ publishProgramme: true });
    expect(on.ok && on.value.publishProgramme).toBe(true);
  });
});
