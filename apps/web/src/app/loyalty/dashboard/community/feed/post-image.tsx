'use client';

import { useState } from 'react';

/**
 * CP2-03: the picture of an approved business post. Loaded through the same-origin customer proxy, which re-checks the post's visibility on every request.
 * If the image cannot be loaded (revoked, removed, storage unavailable) the card quietly falls back to its text: nothing broken is ever shown.
 * The business writes no description, so the alternative text names the publisher ("Picture shared by {name}"); the post text next to it carries the meaning.
 */
export function PostImage({ handle, alt, className }: { handle: string; alt: string; className?: string | undefined }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return <img src={`/api/network-post-image/${handle}`} alt={alt} className={className} loading="lazy" decoding="async" onError={() => setFailed(true)} data-testid="feed-post-image" />;
}
