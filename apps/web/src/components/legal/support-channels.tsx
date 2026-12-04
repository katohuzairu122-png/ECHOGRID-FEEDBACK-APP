import { listSupportChannelSlots } from '@/lib/support-channels';

/** Configured help channels and social handles (a channel without a configured URL is a non-link placeholder). */
export function SupportChannels({ heading, className }: { heading: string; className?: string | undefined }) {
  const channels = listSupportChannelSlots();
  return (
    <section className={className} data-testid="support-channels">
      <h2 className="font-semibold text-neutral-950">{heading}</h2>
      <ul className="mt-3 flex flex-wrap gap-3">
        {channels.map((c) => (
          <li key={c.key}>
            {c.href ? (
              <a
                href={c.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
              >
                {c.label}
              </a>
            ) : (
              <span
                data-placeholder="true"
                aria-disabled="true"
                className="inline-flex min-h-11 items-center rounded-full border border-dashed border-neutral-300 px-4 text-sm font-medium text-neutral-500"
              >
                {c.label} · @tentaship
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
