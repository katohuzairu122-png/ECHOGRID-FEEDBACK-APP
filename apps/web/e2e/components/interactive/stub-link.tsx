import type { AnchorHTMLAttributes, ReactNode } from 'react';
/** Browser-test stand-in for next/link (no router exists in a static fixture): a plain anchor. */
export default function Link({ href, children, ...rest }: { href: string; children?: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) { return <a href={href} {...rest}>{children}</a>; }
