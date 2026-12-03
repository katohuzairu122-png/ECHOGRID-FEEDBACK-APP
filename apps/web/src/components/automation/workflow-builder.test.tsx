import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/loyalty.json';
import ar from '../../../messages/ar/loyalty.json';

vi.mock('@/lib/actions/automation', () => ({ automationAction: vi.fn() }));
import { WorkflowBuilder } from './workflow-builder';
import { AutomationControls } from './automation-controls';

const wrap = (ui: React.ReactElement, locale: 'en' | 'ar' = 'en') => (
  <div dir={locale === 'ar' ? 'rtl' : 'ltr'} lang={locale}>
    <NextIntlClientProvider locale={locale} timeZone="UTC" messages={{ loyalty: locale === 'ar' ? ar : en }}>{ui}</NextIntlClientProvider>
  </div>
);
const hidden = (container: HTMLElement) => JSON.parse((container.querySelector('input[name="definition"]') as HTMLInputElement).value) as { trigger: string; maxRunsPerCustomer: number | null; steps: Record<string, unknown>[] };

describe('WorkflowBuilder (CONT-08)', () => {
  it('serialises the visual steps into the single definition field the API validates', () => {
    const { container } = render(wrap(<WorkflowBuilder />));
    expect(hidden(container).steps).toEqual([]);
    fireEvent.change(screen.getByLabelText('When this happens'), { target: { value: 'first_purchase' } });
    fireEvent.change(screen.getByLabelText('Add a step'), { target: { value: 'grant_bonus_points' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Points'), { target: { value: '25' } });
    expect(hidden(container)).toMatchObject({ trigger: 'first_purchase', maxRunsPerCustomer: 1, steps: [{ id: 's1', type: 'action', action: 'grant_bonus_points', points: 25 }] });
  });
  it('reorders and removes steps', () => {
    const { container } = render(wrap(<WorkflowBuilder />));
    for (const k of ['delay', 'add_tag']) {
      fireEvent.change(screen.getByLabelText('Add a step'), { target: { value: k } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    }
    fireEvent.click(screen.getAllByRole('button', { name: 'Move up' })[1]!);
    expect(hidden(container).steps.map((s) => s.id)).toEqual(['s2', 's1']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove step' })[0]!);
    expect(hidden(container).steps.map((s) => s.id)).toEqual(['s1']);
  });
  it('says plainly that message steps are not sent, only when one is present', () => {
    render(wrap(<WorkflowBuilder />));
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.change(screen.getByLabelText('Add a step'), { target: { value: 'send_message' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByRole('note')).toHaveTextContent('no message is sent');
  });
  it('renders in Arabic (RTL) with translated labels', () => {
    render(wrap(<WorkflowBuilder />, 'ar'));
    expect(screen.getByLabelText('اسم سير العمل')).toBeInTheDocument();
  });
});

describe('AutomationControls', () => {
  it('requires a confirmation field and renders only the offered intents', () => {
    render(wrap(<AutomationControls id="w1" intents={['pause', 'archive']} />));
    expect(screen.getByRole('checkbox', { name: 'I confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull();
  });
  it('renders nothing when no action is offered', () => {
    const { container } = render(wrap(<AutomationControls id="w1" intents={[]} />));
    expect(container.querySelector('form')).toBeNull();
  });
});
