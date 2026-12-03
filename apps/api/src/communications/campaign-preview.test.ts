import { describe, expect, it } from 'vitest';
import { previewMessage } from './campaign-preview';

describe('previewMessage', () => {
  it('keeps the subject for email only and never invents recipient data', () => {
    expect(previewMessage('email', 'Hello', 'Body').subject).toBe('Hello');
    expect(previewMessage('whatsapp', 'ignored', 'Body').subject).toBeNull();
    expect(previewMessage('sms', 'ignored', 'Body').subject).toBeNull();
  });
  it('marks every preview synthetic', () => { expect(previewMessage('email', null, 'x').synthetic).toBe(true); });
  it('counts GSM-7 SMS segments at the 160 / 153 boundaries', () => {
    expect(previewMessage('sms', null, 'a'.repeat(160))).toMatchObject({ smsSegments: 1, encoding: 'gsm7' });
    expect(previewMessage('sms', null, 'a'.repeat(161))).toMatchObject({ smsSegments: 2 });
    expect(previewMessage('sms', null, 'a'.repeat(306))).toMatchObject({ smsSegments: 2 });
    expect(previewMessage('sms', null, 'a'.repeat(307))).toMatchObject({ smsSegments: 3 });
  });
  it('switches to UCS-2 for Arabic and counts at 70 / 67', () => {
    expect(previewMessage('sms', null, 'مرحبا')).toMatchObject({ encoding: 'ucs2', smsSegments: 1 });
    expect(previewMessage('sms', null, 'م'.repeat(70)).smsSegments).toBe(1);
    expect(previewMessage('sms', null, 'م'.repeat(71)).smsSegments).toBe(2);
  });
  it('counts characters by code point, not UTF-16 unit', () => { expect(previewMessage('whatsapp', null, '😀😀').characters).toBe(2); });
  it('non-SMS channels carry no segment count', () => { expect(previewMessage('email', 's', 'b')).toMatchObject({ smsSegments: null, encoding: null }); });
});
