import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { BusinessAgreementField } from './business-agreement-field';
import { B2bTermsBridgeNote } from './b2b-terms-bridge-note';

const ID = '11111111-1111-4111-8111-111111111111';
const ref = { versionId: ID, versionNo: 3, effectiveDate: null };

describe('BusinessAgreementField', () => {
  it('is a required, unchecked checkbox linked to the exact version, with the version id in a hidden field', () => {
    renderWithIntl(<BusinessAgreementField requirement={{ agreement: { versionId: ID, versionNo: 4, locale: 'en', title: 'T', effectiveDate: null } }} />);
    const box = screen.getByRole('checkbox');
    expect(box).toBeRequired(); expect(box).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Business Services Agreement' })).toHaveAttribute('href', `/legal/business-services-agreement/versions/${ID}`);
    expect(document.querySelector('input[name="agreementVersionId"]')).toHaveValue(ID);
    expect(screen.getByText(/version 4/i)).toBeInTheDocument();
  });
});

describe('B2bTermsBridgeNote', () => {
  it('says nothing is available when nothing is published', () => {
    renderWithIntl(<B2bTermsBridgeNote status={{ state: 'no_published_terms' }} />);
    expect(screen.getByTestId('b2b-terms-bridge')).toHaveTextContent(/not available yet/i);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('says a Legal Center publication alone does not open B2B participation', () => {
    renderWithIntl(<B2bTermsBridgeNote status={{ state: 'awaiting_b2b_activation', legalCenter: ref }} />);
    expect(screen.getByTestId('b2b-terms-bridge')).toHaveTextContent(/not yet open for acceptance/i);
    expect(screen.getByRole('link')).toHaveAttribute('href', `/legal/b2b-participation-terms/versions/${ID}`);
  });
  it('reports an open state, with no acceptance control of its own', () => {
    renderWithIntl(<B2bTermsBridgeNote status={{ state: 'available', b2b: { version: 'b-1', effectiveAt: '2027-02-03T00:00:00.000Z' }, legalCenter: ref, match: 'different' }} />);
    expect(screen.getByTestId('b2b-terms-bridge')).toHaveTextContent('b-1');
    expect(screen.queryByRole('button')).toBeNull(); expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
