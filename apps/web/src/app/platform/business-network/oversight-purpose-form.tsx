export function OversightPurposeForm({
  purpose,
  label,
  hint,
  submitLabel,
  value = '',
}: {
  purpose: string;
  label: string;
  hint: string;
  submitLabel: string;
  value?: string;
}) {
  return (
    <form method="get" className="grid max-w-2xl gap-3 rounded-xl border p-4">
      <input type="hidden" name="purpose" value={purpose} />
      <label htmlFor="purposeDetails" className="font-medium">
        {label}
      </label>
      <p id="purposeHint" className="text-sm text-neutral-600">
        {hint}
      </p>
      <textarea
        id="purposeDetails"
        name="purposeDetails"
        required
        minLength={10}
        maxLength={500}
        defaultValue={value}
        aria-describedby="purposeHint"
        className="min-h-24 rounded border p-3"
      />
      <button type="submit" className="w-fit rounded bg-slate-900 px-4 py-2 text-white">
        {submitLabel}
      </button>
    </form>
  );
}
