CREATE TABLE "business_post_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"reporter_customer_id" uuid NOT NULL,
	"reason_code" text NOT NULL,
	"priority" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"hidden_pending_at" timestamp with time zone,
	"hidden_pending_by" uuid,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_post_reports_reason_valid" CHECK ("business_post_reports"."reason_code" IN ('spam','harassment','threat','scam','impersonation','misleading','illegal','personal_data','unsafe_link','other')),
	CONSTRAINT "business_post_reports_priority_valid" CHECK ("business_post_reports"."priority" IN ('urgent','normal')),
	CONSTRAINT "business_post_reports_status_valid" CHECK ("business_post_reports"."status" IN ('open','dismissed','actioned')),
	CONSTRAINT "business_post_reports_note_length" CHECK ("business_post_reports"."note" IS NULL OR char_length("business_post_reports"."note") <= 300),
	CONSTRAINT "business_post_reports_resolved_evidence" CHECK (("business_post_reports"."status" = 'open') = ("business_post_reports"."resolved_at" IS NULL AND "business_post_reports"."resolved_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "community_appeal_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"appeal_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"reviewer_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"replacement_reason_code" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_appeal_decisions_outcome_valid" CHECK ("community_appeal_decisions"."outcome" IN ('upheld','overturned','modified')),
	CONSTRAINT "community_appeal_decisions_reason_length" CHECK (char_length("community_appeal_decisions"."reason") BETWEEN 1 AND 1000),
	CONSTRAINT "community_appeal_decisions_replacement_shape" CHECK (("community_appeal_decisions"."outcome" = 'modified') = ("community_appeal_decisions"."replacement_reason_code" IS NOT NULL)),
	CONSTRAINT "community_appeal_decisions_replacement_valid" CHECK ("community_appeal_decisions"."replacement_reason_code" IS NULL OR "community_appeal_decisions"."replacement_reason_code" IN ('hate_or_harassment','threats','sexual_content','illegal_goods_services','fraud_or_scam','impersonation','personal_data','misleading_claim','competitor_disparagement','unsafe_link','spam_or_duplicate'))
);
--> statement-breakpoint
CREATE TABLE "community_appeals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"notice_id" uuid NOT NULL,
	"action_id" uuid NOT NULL,
	"filed_by" uuid NOT NULL,
	"statement" text NOT NULL,
	"filed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_appeals_statement_length" CHECK (char_length("community_appeals"."statement") BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE TABLE "community_moderation_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"action_id" uuid,
	"post_id" uuid,
	"reason_code" text,
	"automated_checks_contributed" boolean DEFAULT false NOT NULL,
	"effect_code" text NOT NULL,
	"appeal_deadline_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_moderation_notices_kind_valid" CHECK ("community_moderation_notices"."kind" IN ('rejection','post_removal','level_change','appeal_outcome','reinstatement')),
	CONSTRAINT "community_moderation_notices_reason_valid" CHECK ("community_moderation_notices"."reason_code" IS NULL OR "community_moderation_notices"."reason_code" IN ('hate_or_harassment','threats','sexual_content','illegal_goods_services','fraud_or_scam','impersonation','personal_data','misleading_claim','competitor_disparagement','unsafe_link','spam_or_duplicate')),
	CONSTRAINT "community_moderation_notices_effect_length" CHECK (char_length("community_moderation_notices"."effect_code") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE "business_post_reports" ADD CONSTRAINT "business_post_reports_post_id_network_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."network_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_post_reports" ADD CONSTRAINT "business_post_reports_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_post_reports" ADD CONSTRAINT "business_post_reports_reporter_customer_id_customers_id_fk" FOREIGN KEY ("reporter_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_post_reports" ADD CONSTRAINT "business_post_reports_hidden_pending_by_users_id_fk" FOREIGN KEY ("hidden_pending_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_post_reports" ADD CONSTRAINT "business_post_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeal_decisions" ADD CONSTRAINT "community_appeal_decisions_appeal_id_community_appeals_id_fk" FOREIGN KEY ("appeal_id") REFERENCES "public"."community_appeals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeal_decisions" ADD CONSTRAINT "community_appeal_decisions_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeals" ADD CONSTRAINT "community_appeals_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeals" ADD CONSTRAINT "community_appeals_notice_id_community_moderation_notices_id_fk" FOREIGN KEY ("notice_id") REFERENCES "public"."community_moderation_notices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeals" ADD CONSTRAINT "community_appeals_action_id_community_enforcement_actions_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."community_enforcement_actions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_appeals" ADD CONSTRAINT "community_appeals_filed_by_users_id_fk" FOREIGN KEY ("filed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_notices" ADD CONSTRAINT "community_moderation_notices_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_notices" ADD CONSTRAINT "community_moderation_notices_action_id_community_enforcement_actions_id_fk" FOREIGN KEY ("action_id") REFERENCES "public"."community_enforcement_actions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_notices" ADD CONSTRAINT "community_moderation_notices_post_id_network_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."network_posts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_moderation_notices" ADD CONSTRAINT "community_moderation_notices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_post_reports_open_uq" ON "business_post_reports" USING btree ("reporter_customer_id","post_id") WHERE "business_post_reports"."status" = 'open';--> statement-breakpoint
CREATE INDEX "business_post_reports_queue_idx" ON "business_post_reports" USING btree ("status","priority","created_at");--> statement-breakpoint
CREATE INDEX "business_post_reports_post_idx" ON "business_post_reports" USING btree ("post_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_appeal_decisions_one_per_appeal_uq" ON "community_appeal_decisions" USING btree ("appeal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "community_appeals_one_per_notice_uq" ON "community_appeals" USING btree ("notice_id");--> statement-breakpoint
CREATE INDEX "community_appeals_business_idx" ON "community_appeals" USING btree ("business_id","filed_at");--> statement-breakpoint
CREATE INDEX "community_moderation_notices_business_idx" ON "community_moderation_notices" USING btree ("business_id","created_at");--> statement-breakpoint
-- COMMUNITY-SCREEN-01F/01G guards. None of these tables stores post text.
CREATE OR REPLACE FUNCTION business_post_report_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM network_posts p WHERE p.id = NEW.post_id AND p.content_class = 'business' AND p.business_id = NEW.business_id) THEN
      RAISE EXCEPTION 'a report must name a business post of the stated business' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.status <> 'open' THEN
      RAISE EXCEPTION 'a report starts open' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'business post reports are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'a resolved report is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.reporter_customer_id IS DISTINCT FROM OLD.reporter_customer_id
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code OR NEW.priority IS DISTINCT FROM OLD.priority OR NEW.note IS DISTINCT FROM OLD.note
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'report identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.hidden_pending_at IS NOT NULL AND NEW.hidden_pending_at IS DISTINCT FROM OLD.hidden_pending_at THEN
    RAISE EXCEPTION 'the hide-pending-review record is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER business_post_report_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON business_post_reports FOR EACH ROW EXECUTE FUNCTION business_post_report_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION community_moderation_notice_check() RETURNS trigger AS $$
BEGIN
  IF NEW.action_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM community_enforcement_actions a WHERE a.id = NEW.action_id AND a.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a notice must name an action of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.post_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM network_posts p WHERE p.id = NEW.post_id AND p.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a notice must name a post of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_moderation_notice_check_trg BEFORE INSERT ON community_moderation_notices FOR EACH ROW EXECUTE FUNCTION community_moderation_notice_check();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION community_appeal_check() RETURNS trigger AS $$
DECLARE n community_moderation_notices%ROWTYPE;
BEGIN
  SELECT * INTO n FROM community_moderation_notices WHERE id = NEW.notice_id;
  IF n.id IS NULL OR n.business_id <> NEW.business_id OR n.action_id IS DISTINCT FROM NEW.action_id THEN
    RAISE EXCEPTION 'an appeal must name a notice and action of the same business' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF n.kind NOT IN ('rejection','post_removal','level_change') OR n.appeal_deadline_at IS NULL THEN
    RAISE EXCEPTION 'this notice cannot be appealed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF now() > n.appeal_deadline_at THEN
    RAISE EXCEPTION 'the appeal deadline has passed' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_appeal_check_trg BEFORE INSERT ON community_appeals FOR EACH ROW EXECUTE FUNCTION community_appeal_check();
--> statement-breakpoint
-- Reviewer separation (matrix §2, §7): the reviewer is not the person who recorded the contested action, not a platform approver or decider of any revision of that post, and not the filer.
CREATE OR REPLACE FUNCTION community_appeal_decision_check() RETURNS trigger AS $$
DECLARE ap community_appeals%ROWTYPE; act community_enforcement_actions%ROWTYPE;
BEGIN
  SELECT * INTO ap FROM community_appeals WHERE id = NEW.appeal_id;
  SELECT * INTO act FROM community_enforcement_actions WHERE id = ap.action_id;
  IF ap.id IS NULL OR act.id IS NULL THEN
    RAISE EXCEPTION 'an appeal decision must name an existing appeal' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.reviewer_id = act.recorded_by OR NEW.reviewer_id = ap.filed_by THEN
    RAISE EXCEPTION 'the reviewer cannot be the decider of the contested action or the filer' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF act.post_id IS NOT NULL AND (
       EXISTS (SELECT 1 FROM network_post_revisions r WHERE r.post_id = act.post_id AND r.decided_by = NEW.reviewer_id)
    OR EXISTS (SELECT 1 FROM network_revision_approvals ra JOIN network_post_revisions r ON r.id = ra.revision_id WHERE r.post_id = act.post_id AND ra.approver_user_id = NEW.reviewer_id)) THEN
    RAISE EXCEPTION 'the reviewer cannot be an original approver of the contested post' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_appeal_decision_check_trg BEFORE INSERT ON community_appeal_decisions FOR EACH ROW EXECUTE FUNCTION community_appeal_decision_check();
--> statement-breakpoint
CREATE TRIGGER community_moderation_notices_append_only_trg BEFORE UPDATE OR DELETE ON community_moderation_notices FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
CREATE TRIGGER community_appeals_append_only_trg BEFORE UPDATE OR DELETE ON community_appeals FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
CREATE TRIGGER community_appeal_decisions_append_only_trg BEFORE UPDATE OR DELETE ON community_appeal_decisions FOR EACH ROW EXECUTE FUNCTION community_publication_append_only();
--> statement-breakpoint
CREATE TRIGGER business_post_reports_no_truncate BEFORE TRUNCATE ON business_post_reports FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_moderation_notices_no_truncate BEFORE TRUNCATE ON community_moderation_notices FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_appeals_no_truncate BEFORE TRUNCATE ON community_appeals FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_appeal_decisions_no_truncate BEFORE TRUNCATE ON community_appeal_decisions FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE business_post_reports ENABLE ALWAYS TRIGGER business_post_report_guard_trg;
--> statement-breakpoint
ALTER TABLE community_moderation_notices ENABLE ALWAYS TRIGGER community_moderation_notice_check_trg;
--> statement-breakpoint
ALTER TABLE community_appeals ENABLE ALWAYS TRIGGER community_appeal_check_trg;
--> statement-breakpoint
ALTER TABLE community_appeal_decisions ENABLE ALWAYS TRIGGER community_appeal_decision_check_trg;
--> statement-breakpoint
ALTER TABLE community_moderation_notices ENABLE ALWAYS TRIGGER community_moderation_notices_append_only_trg;
--> statement-breakpoint
ALTER TABLE community_appeals ENABLE ALWAYS TRIGGER community_appeals_append_only_trg;
--> statement-breakpoint
ALTER TABLE community_appeal_decisions ENABLE ALWAYS TRIGGER community_appeal_decisions_append_only_trg;
--> statement-breakpoint
ALTER TABLE business_post_reports ENABLE ALWAYS TRIGGER business_post_reports_no_truncate;
--> statement-breakpoint
ALTER TABLE community_moderation_notices ENABLE ALWAYS TRIGGER community_moderation_notices_no_truncate;
--> statement-breakpoint
ALTER TABLE community_appeals ENABLE ALWAYS TRIGGER community_appeals_no_truncate;
--> statement-breakpoint
ALTER TABLE community_appeal_decisions ENABLE ALWAYS TRIGGER community_appeal_decisions_no_truncate;
