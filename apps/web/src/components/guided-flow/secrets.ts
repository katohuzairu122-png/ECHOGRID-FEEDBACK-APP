/**
 * GUIDED-UX-01: drafts, reminders and saved progress must never carry authentication or payment secrets. A feature declares the field names that
 * are secret; this filter removes them (at any depth) from anything that is about to be saved or summarised. It also refuses common secret names
 * by default so a forgotten declaration still fails closed.
 */
const ALWAYS_SECRET = /^(password|passcode|pin|otp|code|token|secret|cvv|cvc|card(number)?|iban|accountnumber|verificationproof|authorization)$/i;

export function stripSecrets<T>(value: T, secretKeys: readonly string[] = []): T {
  const declared = new Set(secretKeys.map((k) => k.toLowerCase()));
  const walk = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(walk);
    if (input && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>)
          .filter(([key]) => !ALWAYS_SECRET.test(key) && !declared.has(key.toLowerCase()))
          .map(([key, v]) => [key, walk(v)]),
      );
    }
    return input;
  };
  return walk(value) as T;
}
