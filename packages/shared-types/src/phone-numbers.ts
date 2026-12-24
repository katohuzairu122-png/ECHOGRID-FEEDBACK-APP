/**
 * CASHIER-CX-02K: the single international telephone catalogue and normaliser. Pure and dependency free so the web app, the API and tests share it.
 *
 * Scope and honesty: this knows every ISO 3166-1 territory that has an international dialling code, parses a pasted international number by longest dialling
 * prefix, applies a selected country to a national number, strips a national trunk prefix and rejects anything outside E.164 length. It does NOT validate a
 * number against a country's numbering plan (no libphonenumber metadata is bundled), so a well-formed but unassigned number is accepted here and simply finds
 * no customer. Country names are never stored here: they are localized at display time with `Intl.DisplayNames`.
 */
export interface DiallingTerritory {
  /** ISO 3166-1 alpha-2. */
  iso: string;
  /** Digits of the international prefix without "+" (NANP territories share "1", Kazakhstan shares "7" with Russia). */
  dial: string;
}

// ISO:dial pairs. Territories that share a prefix are listed separately so a branch in Canada and a branch in the United States both resolve to +1.
const RAW =
  'AF:93 AL:355 DZ:213 AS:1 AD:376 AO:244 AI:1 AG:1 AR:54 AM:374 AW:297 AU:61 AT:43 AZ:994 BS:1 BH:973 BD:880 BB:1 BY:375 BE:32 BZ:501 BJ:229 BM:1 BT:975 BO:591 BA:387 BW:267 BR:55 IO:246 VG:1 BN:673 BG:359 BF:226 BI:257 KH:855 CM:237 CA:1 CV:238 KY:1 CF:236 TD:235 CL:56 CN:86 CX:61 CC:61 CO:57 KM:269 CK:682 CR:506 HR:385 CU:53 CW:599 CY:357 CZ:420 CD:243 DK:45 DJ:253 DM:1 DO:1 TL:670 EC:593 EG:20 SV:503 GQ:240 ER:291 EE:372 SZ:268 ET:251 FK:500 FO:298 FJ:679 FI:358 FR:33 GF:594 PF:689 GA:241 GM:220 GE:995 DE:49 GH:233 GI:350 GR:30 GL:299 GD:1 GP:590 GU:1 GT:502 GG:44 GN:224 GW:245 GY:592 HT:509 HN:504 HK:852 HU:36 IS:354 IN:91 ID:62 IR:98 IQ:964 IE:353 IM:44 IL:972 IT:39 CI:225 JM:1 JP:81 JE:44 JO:962 KZ:7 KE:254 KI:686 XK:383 KW:965 KG:996 LA:856 LV:371 LB:961 LS:266 LR:231 LY:218 LI:423 LT:370 LU:352 MO:853 MG:261 MW:265 MY:60 MV:960 ML:223 MT:356 MH:692 MQ:596 MR:222 MU:230 YT:262 MX:52 FM:691 MD:373 MC:377 MN:976 ME:382 MS:1 MA:212 MZ:258 MM:95 NA:264 NR:674 NP:977 NL:31 NC:687 NZ:64 NI:505 NE:227 NG:234 NU:683 NF:672 KP:850 MK:389 MP:1 NO:47 OM:968 PK:92 PW:680 PS:970 PA:507 PG:675 PY:595 PE:51 PH:63 PL:48 PT:351 PR:1 QA:974 CG:242 RE:262 RO:40 RU:7 RW:250 BL:590 SH:290 KN:1 LC:1 MF:590 PM:508 VC:1 WS:685 SM:378 ST:239 SA:966 SN:221 RS:381 SC:248 SL:232 SG:65 SX:1 SK:421 SI:386 SB:677 SO:252 ZA:27 KR:82 SS:211 ES:34 LK:94 SD:249 SR:597 SJ:47 SE:46 CH:41 SY:963 TW:886 TJ:992 TZ:255 TH:66 TG:228 TK:690 TO:676 TT:1 TN:216 TR:90 TM:993 TC:1 TV:688 VI:1 UG:256 UA:380 AE:971 GB:44 US:1 UY:598 UZ:998 VU:678 VA:39 VE:58 VN:84 WF:681 EH:212 YE:967 ZM:260 ZW:263 AC:247 TA:290';

export const DIALLING_TERRITORIES: readonly DiallingTerritory[] = RAW.split(' ').map((p) => {
  const [iso, dial] = p.split(':') as [string, string];
  return { iso, dial };
});

const BY_ISO = new Map(DIALLING_TERRITORIES.map((t) => [t.iso, t]));
/** Distinct dialling prefixes, longest first, for longest-prefix recognition of a pasted international number. */
const PREFIXES = [...new Set(DIALLING_TERRITORIES.map((t) => t.dial))].sort((a, b) => b.length - a.length || a.localeCompare(b));
const PREFIX_SET = new Set(PREFIXES);

/** Countries whose national numbers legitimately begin with 0, so that zero is part of the number and must be kept (Italy and Vatican City). */
const KEEP_LEADING_ZERO = new Set(['IT', 'VA']);

export function territoryForIso(iso: string | null | undefined): DiallingTerritory | null {
  return iso ? (BY_ISO.get(iso.toUpperCase()) ?? null) : null;
}

/** The territories that share one dialling prefix (for example +1, or +7 for Russia and Kazakhstan). */
export function territoriesForDial(dial: string): DiallingTerritory[] {
  return DIALLING_TERRITORIES.filter((t) => t.dial === dial);
}

/** ISO 3166-1 alpha-2 to a regional-indicator flag emoji. */
export function flagEmoji(iso: string): string {
  return [...iso.toUpperCase()].map((ch) => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65)).join('');
}

/**
 * The default country of a cashier session (CASHIER-CX-02K). Priority: the authorised branch's country, then the business operating country, otherwise
 * none (the cashier chooses). The interface language, currency, registration jurisdiction and nationality are never inputs.
 */
export function defaultCountryIso(input: { branchCountryCode?: string | null | undefined; businessCountryCode?: string | null | undefined }): string | null {
  for (const candidate of [input.branchCountryCode, input.businessCountryCode]) {
    const t = territoryForIso(candidate);
    if (t) return t.iso;
  }
  return null;
}

export type PhoneParseResult =
  | { ok: true; e164: string; dial: string; national: string }
  | { ok: false; reason: 'empty' | 'needsCountry' | 'unknownCountryCode' | 'tooShort' | 'tooLong' | 'invalidCharacters' };

function digitsOnly(value: string): string | null {
  const stripped = value.replace(/[\s().\-\u00A0\u200E\u200F\u202A-\u202E]/g, '');
  return /^\+?\d*$/.test(stripped) ? stripped : null;
}

/** Splits "+256772123456" into dial "256" and national "772123456" by the longest known prefix. */
export function splitInternational(digits: string): { dial: string; national: string } | null {
  for (const prefix of PREFIXES) if (digits.startsWith(prefix)) return { dial: prefix, national: digits.slice(prefix.length) };
  return null;
}

/**
 * Normalises what a cashier typed or pasted to E.164.
 *  - "+" or "00" followed by digits is an international number: its prefix is recognised, never doubled.
 *  - A national number needs the selected country; one national trunk "0" is dropped (kept for Italy), and a number that already starts with the selected
 *    prefix and is long enough is treated as international without the plus (so "256772123456" under +256 is not turned into +256256...).
 *  - The result is accepted only within E.164 (8 to 15 digits in total). No numbering-plan check is made.
 */
export function normalizePhone(raw: string, selectedIso: string | null | undefined, options: { prefix?: boolean } = {}): PhoneParseResult {
  const prefix = options.prefix === true;
  const cleaned = digitsOnly(raw.trim());
  if (cleaned === null) return { ok: false, reason: 'invalidCharacters' };
  if (cleaned === '' || cleaned === '+') return { ok: false, reason: 'empty' };
  let digits = cleaned;
  let international = false;
  if (digits.startsWith('+')) { digits = digits.slice(1); international = true; }
  else if (digits.startsWith('00')) { digits = digits.slice(2); international = true; }
  if (international) {
    const split = splitInternational(digits);
    if (!split) return { ok: false, reason: 'unknownCountryCode' };
    // "+44 (0)7700 ..." writes the trunk zero inside an international number: it is not part of it (Italy keeps its zero).
    const keepsZero = territoriesForDial(split.dial).every((t) => KEEP_LEADING_ZERO.has(t.iso));
    return finish(split.dial, split.national.startsWith('0') && !keepsZero ? split.national.slice(1) : split.national, prefix);
  }
  const territory = territoryForIso(selectedIso);
  if (!territory) return { ok: false, reason: 'needsCountry' };
  // A pasted number that already carries the selected prefix (no plus): treat as international when the remainder is a plausible length.
  if (digits.startsWith(territory.dial) && digits.length >= territory.dial.length + 6 && digits.length <= 15) {
    return finish(territory.dial, digits.slice(territory.dial.length), prefix);
  }
  const national = digits.startsWith('0') && !KEEP_LEADING_ZERO.has(territory.iso) ? digits.replace(/^0/, '') : digits;
  return finish(territory.dial, national, prefix);
}

/** `prefix`: HFR-11-R02 progressive recognition accepts a partial number of at least seven digits in total (dial code included) and never a shorter one. */
function finish(dial: string, national: string, prefix = false): PhoneParseResult {
  if (!PREFIX_SET.has(dial)) return { ok: false, reason: 'unknownCountryCode' };
  if (!/^\d+$/.test(national)) return { ok: false, reason: 'invalidCharacters' };
  const total = dial.length + national.length;
  if (prefix ? total < 7 : national.length < 4 || total < 8) return { ok: false, reason: 'tooShort' };
  if (total > 15) return { ok: false, reason: 'tooLong' };
  return { ok: true, e164: `+${dial}${national}`, dial, national };
}

/** Filters territories by a country name (in the given locale) or a dialling code, for the selector's search box. */
export function searchTerritories(query: string, locale: string, limit = 60): DiallingTerritory[] {
  const q = query.trim().toLowerCase().replace(/^\+/, '');
  let names: Intl.DisplayNames | null = null;
  try { names = new Intl.DisplayNames([locale], { type: 'region' }); } catch { names = null; }
  const nameOf = (iso: string) => (names?.of(iso) ?? iso).toLowerCase();
  const sorted = [...DIALLING_TERRITORIES].sort((a, b) => nameOf(a.iso).localeCompare(nameOf(b.iso), locale));
  if (!q) return sorted.slice(0, limit);
  return sorted.filter((t) => nameOf(t.iso).includes(q) || t.dial.startsWith(q) || t.iso.toLowerCase() === q).slice(0, limit);
}
