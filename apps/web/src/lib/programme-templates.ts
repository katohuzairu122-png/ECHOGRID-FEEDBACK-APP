/** CONT-02: web-side shape of the programme template library (API: GET /loyalty/programme-templates). The API allowlists fields and validates every value. */
export interface ProgrammeTemplateDto {
  id: string;
  programType: string;
  suggested: Record<string, string | number>;
  requiredInputs: string[];
  overridable: string[];
}

/** Fields whose value is a decimal string, not a whole number. */
const DECIMAL_FIELDS = new Set(['minimumPurchaseAmount', 'pointsPerCurrencyUnit']);
const WHOLE_FIELDS = new Set(['stampThreshold', 'stampExpiryDays', 'pointsPerPurchase', 'pointsPerCheckin']);
const ALLOWED = new Set([...DECIMAL_FIELDS, ...WHOLE_FIELDS, 'rewardId']);

type FormLike = { get(name: string): FormDataEntryValue | null };

/** Builds the template input from the form: only known fields, blanks omitted, whole numbers as numbers, decimals and ids as strings. Unparseable whole numbers become NaN-free strings the API rejects. */
export function buildTemplateInput(form: FormLike): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const name of ALLOWED) {
    const raw = String(form.get(name) ?? '').trim();
    if (raw === '') continue;
    out[name] = WHOLE_FIELDS.has(name) && /^\d+$/.test(raw) ? Number(raw) : raw;
  }
  return out;
}

export const isTemplateId = (v: string): boolean => /^[a-z_]{1,40}$/.test(v);
