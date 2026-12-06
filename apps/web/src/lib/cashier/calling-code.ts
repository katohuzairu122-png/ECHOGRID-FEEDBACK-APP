import { classifyCashierInput } from '@/lib/cashier-identifier';

/** International input is always available. Prefix options are conveniences, not an allowlist on lookup. */
export const CALLING_CODES = [
  '1', '7', '20', '27', '30', '31', '32', '33', '34', '36', '39', '40', '41', '43', '44', '45',
  '46', '47', '48', '49', '51', '52', '53', '54', '55', '56', '57', '58', '60', '61', '62', '63',
  '64', '65', '66', '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98', '212', '213',
  '216', '218', '220', '221', '233', '234', '237', '241', '243', '249', '250', '251', '252',
  '254', '255', '256', '257', '260', '263', '264', '267', '351', '353', '354', '358', '380',
  '420', '421', '502', '503', '504', '505', '506', '507', '509', '591', '593', '595', '598',
  '852', '853', '855', '880', '886', '960', '961', '962', '963', '964', '965', '966', '967',
  '968', '970', '971', '972', '973', '974', '975', '977', '992', '993', '994', '995', '996', '998',
] as const;

/** Only join a national phone with an explicitly selected prefix. Never rewrite QR identifiers. */
export function withCallingCode(input: string, callingCode: string): string {
  if (!CALLING_CODES.some((code) => code === callingCode)) return input;
  const detected = classifyCashierInput(input);
  if (detected.kind !== 'invalid' || detected.reason !== 'countryCode') return input;
  const national = input.replace(/[\p{Cc}\s().-]/gu, '');
  // Do not modify trunk zeros or guess local dialing rules: staff may always enter full E.164.
  return /^[1-9]\d{3,13}$/.test(national) ? `+${callingCode}${national}` : input;
}
