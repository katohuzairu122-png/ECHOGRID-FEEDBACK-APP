/**
 * Community social choices shared by the client forms and the Server Actions. They live here, not in lib/actions/community-social.ts,
 * because a "use server" module may export only async functions (Next.js refuses to load any action from a file that exports a value).
 */
export const POST_KINDS = ['status', 'purchase_experience', 'recommendation', 'loyalty_journey'] as const;
export const REPORT_REASONS = ['hate_or_harassment', 'threats', 'sexual_content', 'illegal_goods_services', 'fraud_or_scam', 'impersonation', 'personal_data', 'misleading_claim', 'competitor_disparagement', 'unsafe_link', 'spam_or_duplicate'] as const;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
