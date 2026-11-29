CREATE UNIQUE INDEX "b2b_terms_version_digest_uq" ON "b2b_terms_versions" USING btree ("id","terms_digest");
--> statement-breakpoint
CREATE TABLE "b2b_terms_documents" (
  "terms_version_id" uuid PRIMARY KEY NOT NULL,
  "terms_text" text NOT NULL,
  "authored_by_user_id" uuid NOT NULL,
  "authored_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "b2b_terms_documents_text_length" CHECK (char_length(btrim("terms_text")) BETWEEN 1 AND 100000)
);
--> statement-breakpoint
CREATE TABLE "b2b_terms_lifecycle_events" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "terms_version_id" uuid NOT NULL,
  "actor_user_id" uuid NOT NULL,
  "event_type" text NOT NULL,
  "reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "b2b_terms_lifecycle_event_type_check" CHECK ("event_type" IN ('draft_created','submitted','approved','rejected')),
  CONSTRAINT "b2b_terms_lifecycle_reason_check" CHECK (("event_type" IN ('draft_created','submitted') AND "reason" IS NULL) OR ("event_type" IN ('approved','rejected') AND char_length(btrim("reason")) BETWEEN 1 AND 1000))
);
--> statement-breakpoint
CREATE TABLE "b2b_terms_acceptance_receipts" (
  "id" uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  "business_id" uuid NOT NULL,
  "actor_user_id" uuid NOT NULL,
  "terms_version_id" uuid NOT NULL,
  "terms_digest" text NOT NULL,
  "accepted_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "consumed_by_user_id" uuid,
  CONSTRAINT "b2b_terms_acceptance_digest_check" CHECK ("terms_digest" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "b2b_terms_acceptance_expiry_check" CHECK ("expires_at" > "accepted_at"),
  CONSTRAINT "b2b_terms_acceptance_consumed_check" CHECK (("consumed_at" IS NULL) = ("consumed_by_user_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_terms_lifecycle_version_event_uq" ON "b2b_terms_lifecycle_events" USING btree ("terms_version_id","event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_terms_lifecycle_one_decision_uq" ON "b2b_terms_lifecycle_events" USING btree ("terms_version_id") WHERE "event_type" IN ('approved','rejected');--> statement-breakpoint
CREATE INDEX "b2b_terms_lifecycle_version_created_idx" ON "b2b_terms_lifecycle_events" USING btree ("terms_version_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_terms_acceptance_id_business_key" ON "b2b_terms_acceptance_receipts" USING btree ("id","business_id");--> statement-breakpoint
CREATE INDEX "b2b_terms_acceptance_business_idx" ON "b2b_terms_acceptance_receipts" USING btree ("business_id","accepted_at");--> statement-breakpoint
ALTER TABLE "b2b_terms_documents" ADD CONSTRAINT "b2b_terms_documents_terms_version_id_b2b_terms_versions_id_fk" FOREIGN KEY ("terms_version_id") REFERENCES "public"."b2b_terms_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_documents" ADD CONSTRAINT "b2b_terms_documents_authored_by_user_id_users_id_fk" FOREIGN KEY ("authored_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_lifecycle_events" ADD CONSTRAINT "b2b_terms_lifecycle_events_terms_version_id_b2b_terms_versions_id_fk" FOREIGN KEY ("terms_version_id") REFERENCES "public"."b2b_terms_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_lifecycle_events" ADD CONSTRAINT "b2b_terms_lifecycle_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_acceptance_receipts" ADD CONSTRAINT "b2b_terms_acceptance_receipts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_acceptance_receipts" ADD CONSTRAINT "b2b_terms_acceptance_receipts_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_acceptance_receipts" ADD CONSTRAINT "b2b_terms_acceptance_receipts_consumed_by_user_id_users_id_fk" FOREIGN KEY ("consumed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_terms_acceptance_receipts" ADD CONSTRAINT "b2b_terms_acceptance_version_digest_fk" FOREIGN KEY ("terms_version_id","terms_digest") REFERENCES "public"."b2b_terms_versions"("id","terms_digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_participations" ADD COLUMN "acceptance_receipt_id" uuid;--> statement-breakpoint
ALTER TABLE "b2b_participations" ADD CONSTRAINT "b2b_participations_acceptance_receipt_business_fk" FOREIGN KEY ("acceptance_receipt_id","business_id") REFERENCES "public"."b2b_terms_acceptance_receipts"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_participation_events" DROP CONSTRAINT "b2b_participation_events_type_valid";--> statement-breakpoint
ALTER TABLE "b2b_participation_events" ADD CONSTRAINT "b2b_participation_events_type_valid" CHECK ("event_type" IN ('enrolled','terms_reaccepted','suspended','reinstated','withdrawn'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_terms_version_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'draft' OR NEW.effective_at IS NOT NULL OR NEW.retired_at IS NOT NULL THEN
      RAISE EXCEPTION 'B2B terms versions must begin as inactive drafts' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' OR NEW.id IS DISTINCT FROM OLD.id OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'B2B terms version identity is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_terms_version_identity_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON b2b_terms_versions FOR EACH ROW EXECUTE FUNCTION b2b_terms_version_identity_guard();--> statement-breakpoint
ALTER TABLE b2b_terms_versions ENABLE ALWAYS TRIGGER b2b_terms_version_identity_guard_trg;--> statement-breakpoint
ALTER TABLE b2b_terms_versions ENABLE ALWAYS TRIGGER b2b_terms_versions_no_truncate;--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_terms_documents_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'B2B terms documents are immutable' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_terms_documents_append_only_trg BEFORE UPDATE OR DELETE ON b2b_terms_documents FOR EACH ROW EXECUTE FUNCTION b2b_terms_documents_append_only();--> statement-breakpoint
CREATE TRIGGER b2b_terms_documents_no_truncate BEFORE TRUNCATE ON b2b_terms_documents FOR EACH STATEMENT EXECUTE FUNCTION b2b_truncate_denied();--> statement-breakpoint
ALTER TABLE b2b_terms_documents ENABLE ALWAYS TRIGGER b2b_terms_documents_append_only_trg;--> statement-breakpoint
ALTER TABLE b2b_terms_documents ENABLE ALWAYS TRIGGER b2b_terms_documents_no_truncate;--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_terms_lifecycle_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'B2B terms lifecycle evidence is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_terms_lifecycle_events_append_only_trg BEFORE UPDATE OR DELETE ON b2b_terms_lifecycle_events FOR EACH ROW EXECUTE FUNCTION b2b_terms_lifecycle_events_append_only();--> statement-breakpoint
CREATE TRIGGER b2b_terms_lifecycle_events_no_truncate BEFORE TRUNCATE ON b2b_terms_lifecycle_events FOR EACH STATEMENT EXECUTE FUNCTION b2b_truncate_denied();--> statement-breakpoint
ALTER TABLE b2b_terms_lifecycle_events ENABLE ALWAYS TRIGGER b2b_terms_lifecycle_events_append_only_trg;--> statement-breakpoint
ALTER TABLE b2b_terms_lifecycle_events ENABLE ALWAYS TRIGGER b2b_terms_lifecycle_events_no_truncate;--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_terms_lifecycle_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE authored_by uuid; has_draft boolean; has_submission boolean; has_decision boolean;
BEGIN
  PERFORM 1 FROM b2b_terms_versions WHERE id = NEW.terms_version_id AND state = 'draft' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'B2B terms lifecycle requires a draft version' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  SELECT authored_by_user_id INTO authored_by FROM b2b_terms_documents WHERE terms_version_id = NEW.terms_version_id;
  SELECT EXISTS (SELECT 1 FROM b2b_terms_lifecycle_events WHERE terms_version_id = NEW.terms_version_id AND event_type = 'draft_created'),
         EXISTS (SELECT 1 FROM b2b_terms_lifecycle_events WHERE terms_version_id = NEW.terms_version_id AND event_type = 'submitted'),
         EXISTS (SELECT 1 FROM b2b_terms_lifecycle_events WHERE terms_version_id = NEW.terms_version_id AND event_type IN ('approved','rejected'))
    INTO has_draft, has_submission, has_decision;
  IF NEW.event_type = 'draft_created' AND (authored_by IS DISTINCT FROM NEW.actor_user_id OR has_draft OR has_submission OR has_decision) THEN
    RAISE EXCEPTION 'B2B draft creation evidence is invalid' USING ERRCODE = 'integrity_constraint_violation';
  ELSIF NEW.event_type = 'submitted' AND (NOT has_draft OR has_submission OR has_decision) THEN
    RAISE EXCEPTION 'B2B terms submission sequence is invalid' USING ERRCODE = 'integrity_constraint_violation';
  ELSIF NEW.event_type IN ('approved','rejected') AND (NOT has_submission OR has_decision OR authored_by IS NULL OR authored_by = NEW.actor_user_id) THEN
    RAISE EXCEPTION 'B2B terms review requires a submitted draft and independent reviewer' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_terms_lifecycle_insert_guard_trg BEFORE INSERT ON b2b_terms_lifecycle_events FOR EACH ROW EXECUTE FUNCTION b2b_terms_lifecycle_insert_guard();--> statement-breakpoint
ALTER TABLE b2b_terms_lifecycle_events ENABLE ALWAYS TRIGGER b2b_terms_lifecycle_insert_guard_trg;--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_terms_acceptance_receipt_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.expires_at <> NEW.accepted_at + interval '24 hours' OR NEW.accepted_at > now()
       OR NEW.consumed_at IS NOT NULL OR NEW.consumed_by_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'B2B acceptance receipts must be fresh and valid for exactly 24 hours' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP <> 'UPDATE' OR OLD.consumed_at IS NOT NULL OR OLD.consumed_by_user_id IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id OR NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id
     OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at OR NEW.expires_at <> OLD.accepted_at + interval '24 hours'
     OR NEW.consumed_at IS NULL OR NEW.consumed_by_user_id IS NULL
     OR NEW.consumed_at < OLD.accepted_at OR NEW.consumed_at > OLD.expires_at THEN
    RAISE EXCEPTION 'B2B acceptance receipts may only be consumed once' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_terms_acceptance_receipt_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON b2b_terms_acceptance_receipts FOR EACH ROW EXECUTE FUNCTION b2b_terms_acceptance_receipt_guard();--> statement-breakpoint
CREATE TRIGGER b2b_terms_acceptance_receipts_no_truncate BEFORE TRUNCATE ON b2b_terms_acceptance_receipts FOR EACH STATEMENT EXECUTE FUNCTION b2b_truncate_denied();--> statement-breakpoint
ALTER TABLE b2b_terms_acceptance_receipts ENABLE ALWAYS TRIGGER b2b_terms_acceptance_receipt_guard_trg;--> statement-breakpoint
ALTER TABLE b2b_terms_acceptance_receipts ENABLE ALWAYS TRIGGER b2b_terms_acceptance_receipts_no_truncate;--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_participation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  terms_row b2b_terms_versions%ROWTYPE;
  receipt_row b2b_terms_acceptance_receipts%ROWTYPE;
  renewal boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_DELETE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND (
       NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest
       OR NEW.acceptance_receipt_id IS DISTINCT FROM OLD.acceptance_receipt_id OR NEW.accepted_by_user_id IS DISTINCT FROM OLD.accepted_by_user_id
       OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at) THEN
    renewal := true;
  END IF;
  IF TG_OP = 'INSERT' OR renewal THEN
    SELECT * INTO terms_row FROM b2b_terms_versions WHERE id = NEW.terms_version_id;
    IF NOT FOUND OR terms_row.state <> 'active' OR terms_row.terms_digest <> NEW.terms_digest THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_REQUIRES_ACTIVE_TERMS' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.accepted_by_user_id = NEW.enrolled_by_user_id THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_SEPARATE_ACCEPTOR_REQUIRED' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    SELECT * INTO receipt_row FROM b2b_terms_acceptance_receipts WHERE id = NEW.acceptance_receipt_id FOR UPDATE;
    IF NOT FOUND OR receipt_row.business_id <> NEW.business_id OR receipt_row.actor_user_id <> NEW.accepted_by_user_id
       OR receipt_row.terms_version_id <> NEW.terms_version_id OR receipt_row.terms_digest <> NEW.terms_digest
       OR date_trunc('milliseconds', receipt_row.accepted_at) <> date_trunc('milliseconds', NEW.accepted_at) OR receipt_row.expires_at <> receipt_row.accepted_at + interval '24 hours'
       OR receipt_row.expires_at <= now()
       OR receipt_row.consumed_at IS NOT NULL OR receipt_row.consumed_by_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_REQUIRES_FRESH_ACCEPTANCE_RECEIPT' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' THEN RAISE EXCEPTION 'B2B_PARTICIPATION_MUST_START_ACTIVE' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    IF NEW.accepted_by_user_id = NEW.enrolled_by_user_id THEN RAISE EXCEPTION 'B2B_PARTICIPATION_SEPARATE_ACCEPTOR_REQUIRED' USING ERRCODE = 'integrity_constraint_violation'; END IF;
    IF NEW.suspended_at IS NOT NULL OR NEW.suspended_by_user_id IS NOT NULL OR NEW.withdrawn_at IS NOT NULL OR NEW.withdrawn_by_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_INVALID_INITIAL_STATE' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.enrolled_by_user_id IS DISTINCT FROM OLD.enrolled_by_user_id OR NEW.enrolled_at IS DISTINCT FROM OLD.enrolled_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'B2B_PARTICIPATION_IMMUTABLE' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF renewal THEN
    IF NEW.status IS DISTINCT FROM OLD.status OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
       OR NEW.suspended_by_user_id IS DISTINCT FROM OLD.suspended_by_user_id
       OR NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at OR NEW.withdrawn_by_user_id IS DISTINCT FROM OLD.withdrawn_by_user_id THEN
      RAISE EXCEPTION 'B2B_TERMS_REACCEPTANCE_CANNOT_CHANGE_LIFECYCLE' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT ((OLD.status = 'active' AND NEW.status IN ('suspended','withdrawn'))
         OR (OLD.status = 'suspended' AND NEW.status IN ('active','withdrawn'))) THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_TRANSITION_DENIED (% -> %)', OLD.status, NEW.status USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest
       OR NEW.acceptance_receipt_id IS DISTINCT FROM OLD.acceptance_receipt_id OR NEW.accepted_by_user_id IS DISTINCT FROM OLD.accepted_by_user_id
       OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_TERMS_IMMUTABLE_DURING_TRANSITION' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW.status = 'suspended' AND (NEW.suspended_at IS NULL OR NEW.suspended_by_user_id IS NULL
       OR NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at OR NEW.withdrawn_by_user_id IS DISTINCT FROM OLD.withdrawn_by_user_id) THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_SUSPENSION_EVIDENCE_REQUIRED' USING ERRCODE = 'integrity_constraint_violation';
    ELSIF OLD.status = 'suspended' AND NEW.status = 'active'
       AND (NEW.suspended_at IS NOT NULL OR NEW.suspended_by_user_id IS NOT NULL
       OR NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at OR NEW.withdrawn_by_user_id IS DISTINCT FROM OLD.withdrawn_by_user_id) THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_REINSTATEMENT_INVALID' USING ERRCODE = 'integrity_constraint_violation';
    ELSIF NEW.status = 'withdrawn' AND (NEW.withdrawn_at IS NULL OR NEW.withdrawn_by_user_id IS NULL
       OR NEW.suspended_at IS NOT NULL OR NEW.suspended_by_user_id IS NOT NULL) THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_WITHDRAWAL_EVIDENCE_REQUIRED' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    IF NEW.terms_version_id IS DISTINCT FROM OLD.terms_version_id OR NEW.terms_digest IS DISTINCT FROM OLD.terms_digest
       OR NEW.acceptance_receipt_id IS DISTINCT FROM OLD.acceptance_receipt_id OR NEW.accepted_by_user_id IS DISTINCT FROM OLD.accepted_by_user_id
       OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at OR NEW.suspended_at IS DISTINCT FROM OLD.suspended_at
       OR NEW.suspended_by_user_id IS DISTINCT FROM OLD.suspended_by_user_id OR NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at
       OR NEW.withdrawn_by_user_id IS DISTINCT FROM OLD.withdrawn_by_user_id THEN
      RAISE EXCEPTION 'B2B_PARTICIPATION_UPDATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
ALTER TABLE b2b_participations ENABLE ALWAYS TRIGGER b2b_participation_guard_trg;
