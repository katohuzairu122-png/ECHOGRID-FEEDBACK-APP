import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import enPlatform from '../../../../messages/en/platform.json';
import { AttachmentsSection } from './attachments-section';

vi.mock('@/lib/actions/quality-workspace', () => ({ rescanQualityAttachmentAction: vi.fn() }));
const ID = '11111111-1111-4111-8111-111111111111';
const mk = (scanStatus: string, n: string) => ({ id: `22222222-2222-4222-8222-22222222222${n}`, contentType: 'image/png', sizeBytes: 2048, scanStatus, createdAt: '2026-12-18T00:00:00Z' });
const view = (items: ReturnType<typeof mk>[]) => render(<NextIntlClientProvider locale="en" messages={{ platform: enPlatform }}><AttachmentsSection id={ID} items={items} /></NextIntlClientProvider>);

describe('AttachmentsSection (MASTER-05)', () => {
  it('offers a download only for a clean file, a rescan only for an unscanned one, and nothing for an infected one', () => {
    view([mk('CLEAN', '1'), mk('PENDING', '2'), mk('SCAN_UNAVAILABLE', '3'), mk('INFECTED', '4')]);
    expect(screen.getAllByRole('link', { name: 'Download' })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Download' })[0]?.getAttribute('href')).toBe(`/api/platform/quality-attachment/${ID}/22222222-2222-4222-8222-222222222221`);
    expect(screen.getAllByRole('button', { name: 'Scan again' })).toHaveLength(2);
    expect(screen.getByText('Blocked: malware found')).toBeTruthy();
  });
  it('says so when there are no screenshots', () => {
    view([]);
    expect(screen.getByText('No screenshots were attached.')).toBeTruthy();
  });
});
