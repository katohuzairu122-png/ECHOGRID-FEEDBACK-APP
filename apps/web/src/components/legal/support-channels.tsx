import { getSupportChannels } from '@/lib/support-channels';

/** Configured help channels and social handles (renders nothing when none are configured). */
export function SupportChannels({ heading, className }: { heading: string; className?: string | undefined }) {
  const channels = getSupportChannels();
  if (channels.length === 0) return null;
  return (
    <section className={className} data-testid="support-channels">
      <h2 className="font-semibold text-neutral-950">{heading}</h2>
      <ul className="mt-3 flex flex-wrap gap-3">
        {channels.map((c) => (
          <li key={c.key}>
            <a
              href={c.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              {c.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
