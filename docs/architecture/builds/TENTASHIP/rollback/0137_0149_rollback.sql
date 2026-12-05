-- ROLLBACK EVIDENCE for migrations 0137..0149 (COM-LIVE controlled social network). NOT EXECUTED by any workflow.
-- Requires: the Owner's explicit instruction naming the environment, a restore point (Neon snapshot), and a single transaction.
-- Primary recovery is restoring the pre-0137 snapshot; this file is the logical alternative. It DESTROYS all community social data.
-- All 13 migrations are additive (new tables, two new columns on community_content_reports, new functions and triggers).
BEGIN;
-- 0149
DROP TABLE IF EXISTS community_notifications;
DROP TABLE IF EXISTS community_notification_preferences;
-- 0148
DROP TABLE IF EXISTS community_journey_shares;
DROP FUNCTION IF EXISTS community_journey_shares_verify();
-- 0147
DROP TABLE IF EXISTS community_customer_media;
DROP FUNCTION IF EXISTS community_customer_media_guard();
-- 0146 (reports first: it holds the response_id column and the widened subject check)
ALTER TABLE community_content_reports DROP CONSTRAINT IF EXISTS community_reports_one_subject;
ALTER TABLE community_content_reports DROP COLUMN IF EXISTS response_id;
DROP TABLE IF EXISTS community_review_responses;
DROP FUNCTION IF EXISTS community_review_responses_verify();
-- 0144
ALTER TABLE community_content_reports DROP COLUMN IF EXISTS review_id;
ALTER TABLE community_content_reports ADD CONSTRAINT community_reports_one_subject
  CHECK ((post_id IS NOT NULL) <> (comment_id IS NOT NULL));
-- 0145 / 0143
DROP TABLE IF EXISTS community_business_reviews;
DROP FUNCTION IF EXISTS community_business_reviews_verify_purchase();
-- 0142
DROP TABLE IF EXISTS community_customer_reshares;
-- 0141
DROP TABLE IF EXISTS community_content_reports;
-- 0140
DROP TABLE IF EXISTS community_customer_post_comments;
DROP FUNCTION IF EXISTS community_post_comments_one_level();
-- 0139
DROP TABLE IF EXISTS community_customer_post_likes;
-- 0138
DROP TABLE IF EXISTS community_customer_post_revisions;
DROP TABLE IF EXISTS community_customer_posts;
-- 0145 shared function (all dependent triggers are gone with their tables)
DROP FUNCTION IF EXISTS community_deny_truncate();
-- 0137
DROP TABLE IF EXISTS community_customer_blocks;
DROP TABLE IF EXISTS community_customer_follows;
DROP TABLE IF EXISTS community_customer_profiles;
-- Ledger: drizzle.__drizzle_migrations rows for 0137..0149 must also be removed (the 13 highest ids), only if the migration is to be re-run.
COMMIT;
