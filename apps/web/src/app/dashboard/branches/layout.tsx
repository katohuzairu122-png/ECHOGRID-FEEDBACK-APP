import type { ReactNode } from 'react';

// The directory and detail guard separately. A branch grant cannot resolve
// business-wide permissions; apply its exact branch guard in the detail page.
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
