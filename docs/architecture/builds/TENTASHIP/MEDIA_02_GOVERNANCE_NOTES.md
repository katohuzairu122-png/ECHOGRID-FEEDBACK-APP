# MEDIA-02 governance notes: video, mentions, hashtag discovery

Status: design and governance only. Nothing in this document is implemented, activated or approved. Owner decisions D2 (mentions), D5 (limits) and D6 (hashtag discovery) remain open.

## 1. Video (not built; separately controlled; no new cost without Owner authorization)

Owner constraint (resolved): videos are 10-second clips only. Video is its own capability behind its own control. No video control, upload route, table or UI exists, and the editors show no video control.

Before any video upload may be built, the Owner must decide the items below. Values are proposals to decide, not facts; infrastructure costs are UNKNOWN until priced against the current account plan.

| Topic | Proposal to decide | Status |
|---|---|---|
| Accepted formats | MP4 (H.264 video, AAC audio) only; others refused | proposal |
| Maximum duration | 10 seconds, measured server-side from the container, never trusted from the client | Owner constraint |
| File size | one fixed ceiling per clip (value to decide with the storage quota) | open (D5) |
| Compression | server-side transcode to one delivery rendition; original discarded or kept per retention rule | open |
| Storage quota | per business and per customer clip counts and total bytes | open (D5) |
| Delivery bandwidth | how clips are served and cached; egress cost against the current plan | UNKNOWN |
| Moderation | every clip pre-moderated; no direct publication of video; thumbnail and audio review rules | open |
| Estimated infrastructure cost | not estimated; needs storage, transcode and egress prices | UNKNOWN |

Rule: no paid infrastructure (object storage growth, transcoding, stream delivery) is introduced without explicit Owner authorization.

## 2. Controlled business mentions (preserved restriction until D2)

Current behaviour (implemented): official posts may mention PUBLISHED business accounts by their public url name (`@slug`); the Feed resolves a mention to a link only when the business is currently published and active, otherwise it stays plain text. Business and customer posts refuse every mention (`mention_not_allowed`). No mention notifications exist, and mentions never identify a customer.

Preparation for D2 (not active): if the Owner allows business-to-business mentions, the authority is the same resolver already used for official posts (active business, published profile, public slug). The change would be one policy switch in `normalizeBusinessContent` and the screening mention check, plus a notification decision that must follow the existing privacy rules. Customer mentions stay out of scope.

## 3. Hashtag discovery (not activated until D6)

Current behaviour (implemented): hashtags are parsed by the shared parser, normalised, limited (10 distinct, flood and density screening) and rendered as non-link text. There is no search, index or hashtag page.

Architecture preserved for D6: a discovery index would be derived only from approved live revisions of posts in state `published`, joined to the same eligibility the Feed already applies (business published and active; customer discoverable, active, unblocked; moderation restrictions, withdrawn, archived and expired states excluded). It would be a read model rebuilt from those rows, never a second source of truth, and it would be refused for private or restricted publishers. It stays closed behind its own control until D6 is resolved.

## 4. Categories (implemented in 0165)

Eleven fixed identifiers: announcement, business_update, product, service, special_offer, loyalty_reward, event, customer_appreciation, branch_announcement, education, recruitment. A category is a label only. It never creates a reward, an offer record, an event booking or a job application, and a Special Offer or Loyalty Reward post is informational text unless the business separately configures an authoritative reward record.
