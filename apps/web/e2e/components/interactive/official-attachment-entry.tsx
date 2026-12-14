import { createRoot } from 'react-dom/client';
import { OfficialAttachmentPanel } from '@/app/platform/network-moderation/publishing/official-attachment-panel';

/** Real hydrated production component, synthetic same-origin endpoint supplied only by Playwright. */
createRoot(document.getElementById('root')!).render(
  <main className="mx-auto max-w-2xl p-3"><OfficialAttachmentPanel handle="fixtureofficialmedia01" refreshKey="fixture"/></main>,
);
