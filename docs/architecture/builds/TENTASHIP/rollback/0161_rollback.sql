-- ROLLBACK EVIDENCE for migration 0161 (COMMUNITY-SCREEN-01F/01G). Run only on a disposable or backed-up database, never by a runtime role.
-- Drops the four moderation tables and their functions. Their rows are moderation evidence (reports, statements of reasons, appeals and decisions):
-- export them first. The enforcement ledger of migration 0160 is NOT touched.
DROP TABLE IF EXISTS community_appeal_decisions;
--> statement-breakpoint
DROP TABLE IF EXISTS community_appeals;
--> statement-breakpoint
DROP TABLE IF EXISTS community_moderation_notices;
--> statement-breakpoint
DROP TABLE IF EXISTS business_post_reports;
--> statement-breakpoint
DROP FUNCTION IF EXISTS community_appeal_decision_check();
--> statement-breakpoint
DROP FUNCTION IF EXISTS community_appeal_check();
--> statement-breakpoint
DROP FUNCTION IF EXISTS community_moderation_notice_check();
--> statement-breakpoint
DROP FUNCTION IF EXISTS business_post_report_guard();
