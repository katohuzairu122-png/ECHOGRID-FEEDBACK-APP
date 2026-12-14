import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import { BATCH_2_DRAFT_LOCALES, INTENDED_UI_LOCALES, SUPPORTED_LOCALES, textDirection } from '@echo-grid-feedback/shared-types';
import { composeDraftMessages } from './draft-messages';
import { loadMessages } from './load-messages';
import { isLocalLanguagePreview } from './local-preview';
import { runtimeLocaleChoices, searchRuntimeLocales, selectRuntimeLocale } from './runtime-locales';

vi.mock('server-only', () => ({}));

const nestedLeaves = (value: unknown, prefix = ''): string[] => typeof value === 'string'
  ? [prefix]
  : value && typeof value === 'object'
    ? Object.entries(value).flatMap(([key, item]) => nestedLeaves(item, prefix ? `${prefix}.${key}` : key))
    : [];

describe('isolated language runtime', () => {
  it('keeps the stable choices and exact approved preview order separate', () => {
    expect(runtimeLocaleChoices(false)).toEqual(SUPPORTED_LOCALES);
    expect(runtimeLocaleChoices(true)).toEqual(INTENDED_UI_LOCALES);
    expect(textDirection('ur')).toBe('rtl');
    expect(searchRuntimeLocales(runtimeLocaleChoices(true), 'اردو')).toEqual(['ur']);
    expect(searchRuntimeLocales(runtimeLocaleChoices(true), 'espanol')).toEqual(['es']);
    expect(searchRuntimeLocales(runtimeLocaleChoices(true), 'বাংলা')).toEqual(['bn']);
    for (const candidate of ['tl', 'zh', 'AR', 'ja', 'constructor', '__proto__', '../ur']) {
      expect(selectRuntimeLocale(candidate, true)).toBeNull();
    }
  });

  it('requires exact flag, development mode and a loopback host', () => {
    expect(isLocalLanguagePreview('development', 'true', '127.0.0.1:3000')).toBe(true);
    expect(isLocalLanguagePreview('development', 'true', '[::1]:3000')).toBe(true);
    expect(isLocalLanguagePreview('development', 'true', 'localhost')).toBe(true);
    for (const env of ['production', 'test', undefined]) {
      expect(isLocalLanguagePreview(env, 'true', 'localhost')).toBe(false);
    }
    for (const host of [null, 'localhost.example.com', 'app.example.com', 'localhost:3000, attacker']) {
      expect(isLocalLanguagePreview('development', 'true', host)).toBe(false);
    }
    for (const flag of [undefined, '1', 'TRUE', 'false']) {
      expect(isLocalLanguagePreview('development', flag, 'localhost')).toBe(false);
    }
  });

  it.each(BATCH_2_DRAFT_LOCALES)('loads and renders %s under preview or approved release while keeping governing copy unchanged', async (locale) => {
    const english = await loadMessages('en');
    const messages = await loadMessages(locale, true);
    expect(await loadMessages(locale)).toEqual(SUPPORTED_LOCALES.includes(locale) ? messages : english);
    expect(nestedLeaves(messages).sort()).toEqual(nestedLeaves(english).sort());
    expect(messages.legal).toEqual(english.legal);
    expect(messages).toHaveProperty('auth.signup.acceptTermsPrefix', 'I agree to the');
    expect(messages).toHaveProperty('loyalty.customer.join.consentLabel', expect.any(String));
    const onError = vi.fn();
    const t = createTranslator({ locale, messages: messages as NonNullable<Parameters<typeof createTranslator>[0]['messages']>, onError });
    expect(t('common.language.label')).not.toBe('Language');
    const name = 'Synthetic Branch';
    expect(t('branches.workspace.manageNamed', { name })).toContain(name);
    for (const count of [0, 1, 2, 5, 11, 21]) {
      const label = t('branches.workspace.results', { count });
      expect(label).not.toContain('{count');
      expect(label).not.toBe('branches.workspace.results');
    }
    expect(onError).not.toHaveBeenCalled();
  });

  it('allows only exact operational admin labels, never legal acceptance or document copy', () => {
    const english = {
      platform: { legalAdmin: { heading: 'Legal administration', versionCaption: 'Versions of {title}', attestation: 'Binding', nested: { heading: 'Document heading' } } },
      legal: { heading: 'Governing text' },
    };
    const independent = {
      'platform.legalAdmin.heading': 'Administración',
      'platform.legalAdmin.versionCaption': 'Versiones de {title}',
      'platform.legalAdmin.attestation': 'Not approved',
      'platform.legalAdmin.nested.heading': 'Not an approved leaf',
      'legal.heading': 'Not approved',
    };
    expect(composeDraftMessages(english, {}, independent)).toEqual({
      platform: { legalAdmin: { heading: 'Administración', versionCaption: 'Versiones de {title}', attestation: 'Binding', nested: { heading: 'Document heading' } } },
      legal: { heading: 'Governing text' },
    });
  });

  it('does not overlay undeclared keys or protected copy', () => {
    const english = { base: { one: 'One', two: 'Two', notice: 'Notice', contactConsent: 'Binding', rows: ['A', 'B'] } };
    const canonical = { base: { one: 'uno', unknown: 'ignore', contactConsent: 'not approved', rows: ['a'] } };
    const separate = { 'base.two': 'dos', 'base.rows.1': 'b', 'base.unknown': 'ignore' };
    expect(composeDraftMessages(english, canonical, separate)).toEqual({
      base: { one: 'uno', two: 'dos', notice: 'Notice', contactConsent: 'Binding', rows: ['a', 'b'] },
    });
  });
});
