CREATE TABLE "business_exit_policies" (
  "version" text PRIMARY KEY NOT NULL,
  "authorization_digest" text NOT NULL,
  "effective_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  CONSTRAINT "business_exit_policy_digest_check" CHECK ("authorization_digest" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "business_exit_policy_dates_check" CHECK ("revoked_at" IS NULL OR "revoked_at" >= "effective_at")
);
--> statement-breakpoint
CREATE TABLE "business_exit_evidence" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "policy_version" text NOT NULL,
  "reason" text NOT NULL,
  "prepared_receipt_id" uuid NOT NULL,
  "reviewed_receipt_id" uuid NOT NULL,
  "evidence_digest" text NOT NULL,
  "disposition_digest" text NOT NULL,
  "retention_digest" text NOT NULL,
  "prepared_by" uuid NOT NULL,
  "reviewed_by" uuid NOT NULL,
  "recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "business_exit_evidence_reason_check" CHECK ("reason" IN ('permanent_closure','permanent_platform_exit')),
  CONSTRAINT "business_exit_evidence_independence_check" CHECK ("prepared_by" <> "reviewed_by" AND "prepared_receipt_id" <> "reviewed_receipt_id"),
  CONSTRAINT "business_exit_evidence_digests_check" CHECK ("evidence_digest" ~ '^[0-9a-f]{64}$' AND "disposition_digest" ~ '^[0-9a-f]{64}$' AND "retention_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_policy_fk" FOREIGN KEY ("policy_version") REFERENCES "public"."business_exit_policies"("version") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_prepared_receipt_id_audit_log_id_fk" FOREIGN KEY ("prepared_receipt_id") REFERENCES "public"."audit_log"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_reviewed_receipt_id_audit_log_id_fk" FOREIGN KEY ("reviewed_receipt_id") REFERENCES "public"."audit_log"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_prepared_by_users_id_fk" FOREIGN KEY ("prepared_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_evidence" ADD CONSTRAINT "business_exit_evidence_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "business_exit_evidence_review_uq" ON "business_exit_evidence" USING btree ("reviewed_receipt_id");
--> statement-breakpoint
CREATE TABLE "business_exit_occurrences" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "effective_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "revoked_by" uuid,
  "reversal_digest" text,
  CONSTRAINT "business_exit_occurrence_reversal_check" CHECK (("revoked_at" IS NULL AND "revoked_by" IS NULL AND "reversal_digest" IS NULL) OR ("revoked_at" IS NOT NULL AND "revoked_by" IS NOT NULL AND "reversal_digest" IS NOT NULL AND "revoked_at" >= "effective_at" AND "reversal_digest" ~ '^[0-9a-f]{64}$'))
);
--> statement-breakpoint
ALTER TABLE "business_exit_occurrences" ADD CONSTRAINT "business_exit_occurrences_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_occurrences" ADD CONSTRAINT "business_exit_occurrence_evidence_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."business_exit_evidence"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_occurrences" ADD CONSTRAINT "business_exit_occurrences_revoked_by_users_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "business_exit_occurrence_evidence_uq" ON "business_exit_occurrences" USING btree ("evidence_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "business_exit_occurrence_active_uq" ON "business_exit_occurrences" USING btree ("business_id") WHERE "revoked_at" IS NULL;
--> statement-breakpoint
CREATE TABLE "business_exit_cohort" (
  "occurrence_id" uuid NOT NULL,
  "membership_id" uuid NOT NULL,
  CONSTRAINT "business_exit_cohort_occurrence_id_membership_id_pk" PRIMARY KEY("occurrence_id","membership_id")
);
--> statement-breakpoint
ALTER TABLE "business_exit_cohort" ADD CONSTRAINT "business_exit_cohort_occurrence_fk" FOREIGN KEY ("occurrence_id") REFERENCES "public"."business_exit_occurrences"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "business_exit_cohort" ADD CONSTRAINT "business_exit_cohort_membership_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."business_customer_memberships"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "business_exit_cohort_membership_idx" ON "business_exit_cohort" USING btree ("membership_id");
--> statement-breakpoint
CREATE FUNCTION business_exit_policy_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'Exit policy history is immutable'; END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
     (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
  THEN RAISE EXCEPTION 'Only one-way exit policy revocation is permitted'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_policy_no_mutation BEFORE UPDATE OR DELETE ON business_exit_policies FOR EACH ROW EXECUTE FUNCTION business_exit_policy_guard();
--> statement-breakpoint
CREATE TRIGGER business_exit_policy_no_truncate BEFORE TRUNCATE ON business_exit_policies FOR EACH STATEMENT EXECUTE FUNCTION business_exit_policy_guard();
--> statement-breakpoint
CREATE FUNCTION business_exit_evidence_scope_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM audit_log p JOIN audit_log r ON r.id=NEW.reviewed_receipt_id
    WHERE p.id=NEW.prepared_receipt_id AND p.business_id=NEW.business_id AND r.business_id=NEW.business_id
      AND p.actor_user_id=NEW.prepared_by AND r.actor_user_id=NEW.reviewed_by
      AND p.entity_type='business_exit_assessment' AND r.entity_type='business_exit_assessment'
      AND p.action='business.exit_assessment_prepared' AND r.action='business.exit_assessment_reviewed'
      AND p.entity_id=NEW.business_id AND r.entity_id=p.id AND r.created_at>=p.created_at
      AND p.metadata->>'nonbinding'='true' AND r.metadata->>'nonbinding'='true'
      AND p.metadata->>'assessmentDigest' ~ '^[0-9a-f]{64} Only the policy authority can revoke a policy; the app runtime has no grants.
CREATE FUNCTION business_exit_evidence_immutable() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Exit evidence is immutable'; END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_evidence_no_mutation BEFORE UPDATE OR DELETE ON business_exit_evidence FOR EACH ROW EXECUTE FUNCTION business_exit_evidence_immutable();
--> statement-breakpoint
CREATE TRIGGER business_exit_evidence_no_truncate BEFORE TRUNCATE ON business_exit_evidence FOR EACH STATEMENT EXECUTE FUNCTION business_exit_evidence_immutable();
--> statement-breakpoint
CREATE FUNCTION business_exit_occurrence_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Exit occurrence history is immutable'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM business_exit_evidence e JOIN business_exit_policies p ON p.version=e.policy_version
      JOIN businesses b ON b.id=e.business_id
      WHERE e.id=NEW.evidence_id AND e.business_id=NEW.business_id AND b.status='archived' AND NOT b.is_deleted
        AND p.effective_at<=NEW.effective_at AND p.revoked_at IS NULL
        AND e.recorded_at<=NEW.effective_at
    ) THEN RAISE EXCEPTION 'Exit occurrence requires current authorized evidence and archived business'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
     (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by','reversal_digest']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by','reversal_digest'])
  THEN RAISE EXCEPTION 'Only one-way exit reversal is permitted'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_occurrence_write_guard BEFORE INSERT OR UPDATE OR DELETE ON business_exit_occurrences FOR EACH ROW EXECUTE FUNCTION business_exit_occurrence_guard();
--> statement-breakpoint
CREATE TRIGGER business_exit_occurrence_no_truncate BEFORE TRUNCATE ON business_exit_occurrences FOR EACH STATEMENT EXECUTE FUNCTION business_exit_occurrence_guard();
--> statement-breakpoint
CREATE FUNCTION business_exit_cohort_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Cohort membership cannot be reassigned'; END IF;
  IF NOT EXISTS (SELECT 1 FROM business_exit_occurrences e JOIN business_customer_memberships m ON m.business_id=e.business_id
    JOIN customers c ON c.id=m.customer_id
    WHERE e.id=NEW.occurrence_id AND e.revoked_at IS NULL AND m.id=NEW.membership_id
      AND m.status IN ('active','suspended') AND NOT m.is_deleted AND m.joined_at<=e.effective_at
      AND NOT c.is_deleted AND c.anonymized_at IS NULL AND c.status='active'
      AND e.effective_at=date_trunc('milliseconds',transaction_timestamp()))
  THEN RAISE EXCEPTION 'Cohort must be captured in the exit transaction from eligible origin memberships'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_cohort_write_guard BEFORE INSERT OR UPDATE ON business_exit_cohort FOR EACH ROW EXECUTE FUNCTION business_exit_cohort_guard();
--> statement-breakpoint
-- No authorization/evidence rows seeded. No runtime grants. No processing or notices.

      AND r.metadata->>'assessmentDigest'=p.metadata->>'assessmentDigest'
      AND r.metadata->>'decision'='acknowledged'
  ) THEN RAISE EXCEPTION 'Exit evidence must reference a same-business independent assessment'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_evidence_scope_trg BEFORE INSERT ON business_exit_evidence FOR EACH ROW EXECUTE FUNCTION business_exit_evidence_scope_guard();
--> statement-breakpoint
-- Evidence is immutable. Only the policy authority can revoke a policy; the app runtime has no grants.
CREATE FUNCTION business_exit_evidence_immutable() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN RAISE EXCEPTION 'Exit evidence is immutable'; END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_evidence_no_mutation BEFORE UPDATE OR DELETE ON business_exit_evidence FOR EACH ROW EXECUTE FUNCTION business_exit_evidence_immutable();
--> statement-breakpoint
CREATE TRIGGER business_exit_evidence_no_truncate BEFORE TRUNCATE ON business_exit_evidence FOR EACH STATEMENT EXECUTE FUNCTION business_exit_evidence_immutable();
--> statement-breakpoint
CREATE FUNCTION business_exit_occurrence_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Exit occurrence history is immutable'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.revoked_at IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM business_exit_evidence e JOIN business_exit_policies p ON p.version=e.policy_version
      JOIN businesses b ON b.id=e.business_id
      WHERE e.id=NEW.evidence_id AND e.business_id=NEW.business_id AND b.status='archived' AND NOT b.is_deleted
        AND p.effective_at<=NEW.effective_at AND p.revoked_at IS NULL
        AND e.recorded_at<=NEW.effective_at
    ) THEN RAISE EXCEPTION 'Exit occurrence requires current authorized evidence and archived business'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL OR
     (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by','reversal_digest']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by','reversal_digest'])
  THEN RAISE EXCEPTION 'Only one-way exit reversal is permitted'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_occurrence_write_guard BEFORE INSERT OR UPDATE OR DELETE ON business_exit_occurrences FOR EACH ROW EXECUTE FUNCTION business_exit_occurrence_guard();
--> statement-breakpoint
CREATE TRIGGER business_exit_occurrence_no_truncate BEFORE TRUNCATE ON business_exit_occurrences FOR EACH STATEMENT EXECUTE FUNCTION business_exit_occurrence_guard();
--> statement-breakpoint
CREATE FUNCTION business_exit_cohort_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Cohort membership cannot be reassigned'; END IF;
  IF NOT EXISTS (SELECT 1 FROM business_exit_occurrences e JOIN business_customer_memberships m ON m.business_id=e.business_id
    JOIN customers c ON c.id=m.customer_id
    WHERE e.id=NEW.occurrence_id AND e.revoked_at IS NULL AND m.id=NEW.membership_id
      AND m.status IN ('active','suspended') AND NOT m.is_deleted AND m.joined_at<=e.effective_at
      AND NOT c.is_deleted AND c.anonymized_at IS NULL AND c.status='active'
      AND e.effective_at=date_trunc('milliseconds',transaction_timestamp()))
  THEN RAISE EXCEPTION 'Cohort must be captured in the exit transaction from eligible origin memberships'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER business_exit_cohort_write_guard BEFORE INSERT OR UPDATE ON business_exit_cohort FOR EACH ROW EXECUTE FUNCTION business_exit_cohort_guard();
--> statement-breakpoint
-- No authorization/evidence rows seeded. No runtime grants. No processing or notices.
