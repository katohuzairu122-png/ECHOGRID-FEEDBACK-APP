'use client';

import { useState } from 'react';

/** CP2-04: the picture on a submitted revision, shown to the moderator beside the text. A picture that cannot be loaded is stated plainly: a moderator must know the image was not reviewed. */
export function ReviewImage({ revisionId }: { revisionId: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p role="alert" className="text-sm text-danger" data-testid="review-image-unavailable">The attached picture could not be loaded. Do not approve until it can be reviewed.</p>;
  }
  return (
    <figure className="space-y-1" data-testid="review-image">
      <img
        src={`/platform/network-moderation/image/${revisionId}`} alt="Picture attached to this post, submitted for review"
        className="block max-h-80 max-w-full rounded-md border border-neutral-200 object-contain" loading="lazy" decoding="async" onError={() => setFailed(true)}
      />
      <figcaption className="text-xs text-neutral-600">Attached picture (shown only to moderators until approved).</figcaption>
    </figure>
  );
}
