CREATE TABLE "community_screening_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"content_digest" text NOT NULL,
	"policy_version" text NOT NULL,
	"outcome" text NOT NULL,
	"checks" jsonb NOT NULL,
	"result_digest" text NOT NULL,
	"evaluated_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_screening_decisions_outcome_valid" CHECK ("community_screening_decisions"."outcome" IN ('eligible','correction_required','review_required'))
);
--> statement-breakpoint
CREATE TABLE "community_screening_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" text NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"document" jsonb NOT NULL,
	"document_digest" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	CONSTRAINT "community_screening_policies_state_valid" CHECK ("community_screening_policies"."state" IN ('draft','active','retired')),
	CONSTRAINT "community_screening_policies_active_evidence" CHECK ("community_screening_policies"."state" <> 'active' OR ("community_screening_policies"."activated_at" IS NOT NULL AND "community_screening_policies"."activated_by" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "community_screening_decisions" ADD CONSTRAINT "community_screening_decisions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_screening_decisions" ADD CONSTRAINT "community_screening_decisions_revision_id_network_post_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."network_post_revisions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_screening_decisions" ADD CONSTRAINT "community_screening_decisions_evaluated_by_users_id_fk" FOREIGN KEY ("evaluated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_screening_policies" ADD CONSTRAINT "community_screening_policies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_screening_policies" ADD CONSTRAINT "community_screening_policies_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_screening_decisions_idem_uq" ON "community_screening_decisions" USING btree ("revision_id","content_digest","policy_version","result_digest");--> statement-breakpoint
CREATE INDEX "community_screening_decisions_business_idx" ON "community_screening_decisions" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_screening_policies_version_uq" ON "community_screening_policies" USING btree ("version");--> statement-breakpoint
CREATE UNIQUE INDEX "community_screening_policies_one_active_uq" ON "community_screening_policies" USING btree ("state") WHERE "community_screening_policies"."state" = 'active';
--> statement-breakpoint
-- COMMUNITY-SCREEN-01B guards. Policies are immutable except for their state and activation evidence; decisions are append-only. None of this grants publication authority.
CREATE OR REPLACE FUNCTION community_screening_policy_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'screening policies are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.version IS DISTINCT FROM OLD.version OR NEW.document IS DISTINCT FROM OLD.document
     OR NEW.document_digest IS DISTINCT FROM OLD.document_digest OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'a screening policy document is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state AND NOT (
       (OLD.state = 'draft' AND NEW.state IN ('active', 'retired')) OR (OLD.state = 'active' AND NEW.state = 'retired')) THEN
    RAISE EXCEPTION 'illegal screening policy transition % -> %', OLD.state, NEW.state USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_screening_policy_guard_trg BEFORE UPDATE OR DELETE ON community_screening_policies
  FOR EACH ROW EXECUTE FUNCTION community_screening_policy_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION community_screening_decision_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'screening decisions are append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER community_screening_decision_append_only_trg BEFORE UPDATE OR DELETE ON community_screening_decisions
  FOR EACH ROW EXECUTE FUNCTION community_screening_decision_append_only();
--> statement-breakpoint
CREATE TRIGGER community_screening_policies_no_truncate BEFORE TRUNCATE ON community_screening_policies FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER community_screening_decisions_no_truncate BEFORE TRUNCATE ON community_screening_decisions FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE community_screening_policies ENABLE ALWAYS TRIGGER community_screening_policy_guard_trg;
--> statement-breakpoint
ALTER TABLE community_screening_decisions ENABLE ALWAYS TRIGGER community_screening_decision_append_only_trg;
--> statement-breakpoint
ALTER TABLE community_screening_policies ENABLE ALWAYS TRIGGER community_screening_policies_no_truncate;
--> statement-breakpoint
ALTER TABLE community_screening_decisions ENABLE ALWAYS TRIGGER community_screening_decisions_no_truncate;
