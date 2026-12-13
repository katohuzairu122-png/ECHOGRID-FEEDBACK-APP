/** MEDIA-01F: honest, plain-language status. A success message is produced ONLY for an outcome that really is published. */
export interface Finding { code: string; severity: 'correction' | 'review' | 'block' | 'unavailable'; field: string }
export type PublishApiResult =
  | { status: 'published'; outcome: 'PASS'; expiresAt: string }
  | { status: 'pending_review'; outcome: 'REVIEW_REQUIRED' }
  | { status: 'draft'; outcome: 'CORRECTION_REQUIRED' | 'BLOCKED' }
  | { status: 'already_published'; outcome: 'PASS' };

export type Tone = 'success' | 'pending' | 'error';
export function describePublish(result: PublishApiResult): { tone: Tone; title: string; detail: string } {
  switch (result.status) {
    case 'published':
      return { tone: 'success', title: 'Published', detail: `Live in the Community Feed until ${result.expiresAt.slice(0, 10)}. Moderators can still review it at any time.` };
    case 'already_published':
      return { tone: 'success', title: 'Already published', detail: 'This revision is already live. Nothing was changed.' };
    case 'pending_review':
      return { tone: 'pending', title: 'Sent for review — not public yet', detail: 'Automated screening needs a person to look at this post. It stays out of the Feed until two other administrators approve it.' };
    case 'draft':
      return result.outcome === 'BLOCKED'
        ? { tone: 'error', title: 'Not published — blocked', detail: 'A safety rule prevents publication of this text. Your draft is saved. Change the flagged content and try again.' }
        : { tone: 'error', title: 'Not published — correction required', detail: 'Your draft is saved but not public. Fix the items below, then publish again.' };
  }
}

const MESSAGES: Record<string, string> = {
  body_empty: 'Write some content.',
  body_too_long: 'The content is longer than 4,000 characters.',
  title_too_long: 'The title is longer than 120 characters.',
  title_invalid: 'The title must be one line of plain text.',
  markup_not_allowed: 'HTML and scripts are not allowed. Use the formatting buttons instead.',
  control_characters: 'Remove hidden control characters.',
  locale_unsupported: 'Choose a supported language.',
  personal_data: 'Remove e-mail addresses and phone numbers.',
  too_many_hashtags: 'Use at most 10 different hashtags.',
  hashtag_flood: 'Repeating the same hashtags many times is not allowed.',
  too_many_mentions: 'Mention at most 5 businesses.',
  too_many_links: 'Use at most 5 links.',
  link_invalid: 'A link is not valid. Only https links without a password are allowed.',
  mention_unknown: 'A mentioned business is not published on Tentaship. Check the @name.',
  duplicate_exact: 'This text duplicates a recent official post.',
  duplicate_similar: 'This text is very similar to a recent official post.',
  link_ip_literal: 'Links to a raw IP address are not allowed.',
  link_lookalike_domain: 'A link uses a look-alike domain and needs review.',
  link_shortener: 'A shortened link hides its destination and needs review.',
  hashtag_density: 'The post is mostly hashtags.',
  spam_pattern: 'The text looks like spam (shouting, repeated characters or words).',
  rule_match: 'A wording rule needs a person to check this text.',
  coverage_limited: 'Automated checks do not cover this language, so a person must review it.',
  mentions_not_checked: 'Mentions could not be verified right now.',
  duplicates_not_checked: 'The duplicate check could not run right now.',
};
export const describeFinding = (code: string) => MESSAGES[code] ?? 'This content needs attention.';
