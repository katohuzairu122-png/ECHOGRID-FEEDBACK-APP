import { describe, expect, it } from 'vitest';
import { withCallingCode } from './calling-code';

describe('explicit cashier country selection', () => {
  it.each([
    ['700 123 456', '256', '+256700123456'],
    ['555.123.4567', '1', '+15551234567'],
    ['+971555123456', '256', '+971555123456'],
    ['00971555123456', '256', '00971555123456'],
    ['\u0002signed.customer.qr\r\n', '256', '\u0002signed.customer.qr\r\n'],
    ['0700123456', '256', '0700123456'],
    ['700123456', '', '700123456'],
    ['700123456', '+bad', '700123456'],
    ['123', '256', '123'],
  ])('maps %j for %j to %j without replacing existing identifiers', (input, code, output) => {
    expect(withCallingCode(input, code)).toBe(output);
  });
});
