import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { languageStates } from '@/lib/legal/legal-center';
import { TranslationStatusPanel } from './translation-status-panel';
import { LegalContextLink } from './legal-context-link';

const row = (locale: string, translationStatus?: string, jurisdiction = 'GLOBAL') => ({ locale, jurisdiction, versionNo: 1, effectiveDate: null, publishedAt: null, ...(translationStatus ? { translationStatus } : {}) });

describe('languageStates (LC-01I)', () => {
  it('treats English as governing and only a recorded approval as a translation', () => {
    const s = languageStates([row('en', 'not_applicable'), row('fr', 'approved'), row('es', 'draft')], 'GLOBAL');
    expect(Object.fromEntries(s.map((l) => [l.code, l.state]))).toEqual({ en: 'governing', fr: 'approved', es: 'notApproved', ar: 'notApproved' });
  });
  it('infers nothing: a row without a status, another jurisdiction, or no data is not an approval', () => {
    expect(languageStates([row('fr')], 'GLOBAL').find((l) => l.code === 'fr')?.state).toBe('notApproved');
    expect(languageStates([row('fr', 'approved', 'KE')], 'GLOBAL').find((l) => l.code === 'fr')?.state).toBe('notApproved');
    expect(languageStates(undefined, 'GLOBAL').map((l) => l.state)).toEqual(['governing', 'notApproved', 'notApproved', 'notApproved']);
  });
});

describe('TranslationStatusPanel and LegalContextLink', () => {
  it('lists each language with its status and never calls an unapproved one a translation', () => {
    renderWithIntl(<TranslationStatusPanel languages={languageStates([row('fr', 'approved')], 'GLOBAL')} />);
    const panel = screen.getByTestId('translation-status');
    expect(panel).toHaveTextContent('Approved translation available');
    expect(panel).toHaveTextContent('No approved translation. The English text governs.');
    expect(panel.querySelector('[lang="ar"]')).toHaveTextContent('العربية');
  });
  it('renders contextual links to the governing documents with no acceptance control', () => {
    renderWithIntl(<><LegalContextLink target="communityStandards" /><LegalContextLink target="privacy" /></>);
    expect(screen.getByRole('link', { name: /Community Standards/ })).toHaveAttribute('href', '/legal/community-standards');
    expect(screen.getByRole('link', { name: /Privacy Policy/ })).toHaveAttribute('href', '/privacy');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
