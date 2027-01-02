import type { SVGProps } from 'react';

/**
 * COMMUNITY-HUB-UX-02: the five Community section symbols, in the same outline convention as `feature-icons.tsx` (24px box, 1.5 stroke,
 * rounded, currentColor) so they follow Day/Night and the active/inactive colour of whatever contains them. Decorative: the accessible
 * name always comes from the control that holds the icon.
 */
function IconBase({ children, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}

/** Community: two overlapping conversation bubbles. */
export function CommunityBubblesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M3.5 4.5A1 1 0 0 1 4.5 3.5h9a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8.5l-3 2.5v-2.5h-1a1 1 0 0 1-1-1v-6Z" />
      <path d="M10 14.5v1.5a1 1 0 0 0 1 1h4.5l3 2.5V17h.5a1 1 0 0 0 1-1v-5.5a1 1 0 0 0-1-1H17" />
    </IconBase>
  );
}

/** Participation: a handshake. */
export function HandshakeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M2.5 9.5 6 7l4 1.5 3-1.5 4 1.5 4.5 2" />
      <path d="M2.5 9.5v5l3.5 1.5M21.5 10.5v4.5L18 16.5" />
      <path d="m6 16 2.5 2.5a1.4 1.4 0 0 0 2-2M8.5 18.5l1.2 1.2a1.4 1.4 0 0 0 2-2M10.5 16.5l2 2a1.4 1.4 0 0 0 2-2l-4.2-4.2a1.6 1.6 0 0 1 2.3-2.3l1.9 1.9" />
    </IconBase>
  );
}

/** My Posts: a document with an editing pen. */
export function DocumentPenIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M13 3.5H6.5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V11" />
      <path d="M13 3.5 18.5 9H14a1 1 0 0 1-1-1V3.5Z" />
      <path d="M8.5 13.5h4M8.5 16.5h2.5" />
      <path d="m19.2 13.2-5.3 5.3-.4 2.3 2.3-.4 5.3-5.3a1.1 1.1 0 0 0 0-1.6l-.3-.3a1.1 1.1 0 0 0-1.6 0Z" />
    </IconBase>
  );
}

/** Insights: a vertical bar chart. */
export function BarChartIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M5 20.5V12M10 20.5V6M15 20.5v-6M20 20.5V9" />
    </IconBase>
  );
}

/** Notices: a notification bell. */
export function NoticeBellIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <IconBase {...props}>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15L6 16.5Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </IconBase>
  );
}
