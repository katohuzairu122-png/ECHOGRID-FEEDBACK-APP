CREATE TABLE "partner_capability_terms" (
  "version" text PRIMARY KEY NOT NULL,
  "terms_text" text NOT NULL,
  "terms_digest" text NOT NULL,
  "authorization_digest" text NOT NULL,
  "effective_at" timestamp with time zone NOT NULL,
  "retired_at" timestamp with time zone,
  CONSTRAINT "partner_cap_terms_digest_check" CHECK ("terms_digest" ~ '^[a-f0-9]{64}$' AND "authorization_digest" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "partner_cap_terms_text_check" CHECK (char_length(btrim("terms_text")) BETWEEN 1 AND 100000),
  CONSTRAINT "partner_cap_terms_version_check" CHECK ("version" ~ '^PCA-[A-Za-z0-9._-]{1,59}$'),
  CONSTRAINT "partner_cap_terms_dates_check" CHECK ("retired_at" IS NULL OR "retired_at" >= "effective_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "partner_cap_terms_current_uq" ON "partner_capability_terms" USING btree ((1)) WHERE "retired_at" IS NULL;
--> statement-breakpoint
CREATE TABLE "partner_capability_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "capability" text NOT NULL,
  "terms_version" text NOT NULL,
  "terms_digest" text NOT NULL,
  "accepted_by" uuid NOT NULL,
  "accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" uuid NOT NULL,
  CONSTRAINT "partner_cap_app_capability_check" CHECK ("capability" IN ('settlement','acquisition')),
  CONSTRAINT "partner_cap_app_status_check" CHECK ("status" IN ('pending','active','rejected','suspended','withdrawn')),
  CONSTRAINT "partner_cap_app_digest_check" CHECK ("terms_digest" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "partner_cap_app_dates_check" CHECK ("updated_at" >= "accepted_at")
);
--> statement-breakpoint
ALTER TABLE "partner_capability_applications" ADD CONSTRAINT "partner_capability_applications_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "partner_capability_applications" ADD CONSTRAINT "partner_cap_app_terms_fk" FOREIGN KEY ("terms_version") REFERENCES "public"."partner_capability_terms"("version") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "partner_capability_applications" ADD CONSTRAINT "partner_capability_applications_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "partner_capability_applications" ADD CONSTRAINT "partner_capability_applications_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "partner_cap_app_live_uq" ON "partner_capability_applications" USING btree ("business_id","capability") WHERE "status" IN ('pending','active','suspended');
--> statement-breakpoint
CREATE INDEX "partner_cap_app_business_idx" ON "partner_capability_applications" USING btree ("business_id","accepted_at");
--> statement-breakpoint
CREATE FUNCTION partner_cap_terms_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'Partner capability terms are immutable'; END IF;
  IF OLD.retired_at IS NOT NULL OR NEW.retired_at IS NULL OR
     (to_jsonb(NEW)-'retired_at') IS DISTINCT FROM (to_jsonb(OLD)-'retired_at')
  THEN RAISE EXCEPTION 'Only one-way terms retirement is permitted'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER partner_cap_terms_no_mutation BEFORE UPDATE OR DELETE ON partner_capability_terms FOR EACH ROW EXECUTE FUNCTION partner_cap_terms_guard();
--> statement-breakpoint
CREATE TRIGGER partner_cap_terms_no_truncate BEFORE TRUNCATE ON partner_capability_terms FOR EACH STATEMENT EXECUTE FUNCTION partner_cap_terms_guard();
--> statement-breakpoint
CREATE FUNCTION partner_cap_app_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'Capability application history is immutable'; END IF;
  IF TG_OP='INSERT' OR NEW.status='withdrawn' THEN
    IF NOT EXISTS (
      SELECT 1 FROM user_business_roles ubr JOIN users u ON u.id=ubr.user_id
      JOIN roles r ON r.id=ubr.role_id AND r.business_id=ubr.business_id
      JOIN role_permissions rp ON rp.role_id=r.id JOIN permissions p ON p.id=rp.permission_id
      WHERE ubr.business_id=NEW.business_id AND ubr.user_id=NEW.updated_by
        AND ubr.branch_id IS NULL AND ubr.deleted_at IS NULL AND r.deleted_at IS NULL
        AND u.status='active' AND NOT u.is_deleted AND u.managed_business_id IS NULL AND p.key='billing:manage'
    ) AND NOT (TG_OP='UPDATE' AND NEW.status='withdrawn' AND EXISTS (
      SELECT 1 FROM users u WHERE u.id=NEW.updated_by AND u.status='active' AND NOT u.is_deleted
        AND u.platform_role='admin' AND u.id<>NEW.accepted_by
        AND NOT EXISTS (SELECT 1 FROM user_business_roles r WHERE r.business_id=NEW.business_id AND r.user_id=u.id AND r.deleted_at IS NULL)
    )) THEN RAISE EXCEPTION 'Direct business-wide capability authority required'; END IF;
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.accepted_by<>NEW.updated_by OR NOT EXISTS (
      SELECT 1 FROM partner_capability_terms t WHERE t.version=NEW.terms_version
      AND t.terms_digest=NEW.terms_digest AND t.retired_at IS NULL AND t.effective_at<=NEW.accepted_at
    ) THEN RAISE EXCEPTION 'Capability application requires current terms acceptance'; END IF;
    IF NOT EXISTS (SELECT 1 FROM businesses b JOIN business_verifications v ON v.business_id=b.id WHERE b.id=NEW.business_id AND b.status='active' AND NOT b.is_deleted AND v.state='verified' AND v.verified_at<=NEW.accepted_at AND (v.expires_at IS NULL OR v.expires_at>NEW.accepted_at)) THEN RAISE EXCEPTION 'Verified active business required'; END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW)-ARRAY['status','updated_at','updated_by']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','updated_at','updated_by'])
    OR NEW.updated_at<OLD.updated_at OR NOT (
      (OLD.status='pending' AND NEW.status IN ('active','rejected','withdrawn')) OR
      (OLD.status='active' AND NEW.status IN ('suspended','withdrawn')) OR
      (OLD.status='suspended' AND NEW.status='withdrawn')
    ) THEN RAISE EXCEPTION 'Invalid capability lifecycle transition'; END IF;
  IF NEW.status IN ('active','rejected','suspended') AND (
    NEW.updated_by=OLD.accepted_by OR NOT EXISTS (
      SELECT 1 FROM users u WHERE u.id=NEW.updated_by AND u.status='active' AND u.platform_role='admin'
    ) OR EXISTS (
      SELECT 1 FROM user_business_roles r WHERE r.business_id=OLD.business_id AND r.user_id=NEW.updated_by AND r.deleted_at IS NULL
    )
  ) THEN RAISE EXCEPTION 'Independent administrator required'; END IF;
  IF (TG_OP='INSERT' OR NEW.status='active') AND NOT EXISTS (
    SELECT 1 FROM partner_capability_terms t JOIN businesses b ON b.id=NEW.business_id
      JOIN business_verifications v ON v.business_id=b.id
    WHERE t.version=NEW.terms_version AND t.terms_digest=NEW.terms_digest AND t.retired_at IS NULL
      AND t.effective_at<=NEW.updated_at AND b.status='active' AND NOT b.is_deleted
      AND v.state='verified' AND v.verified_at<=NEW.updated_at
      AND (v.expires_at IS NULL OR v.expires_at>NEW.updated_at)
  ) THEN RAISE EXCEPTION 'Current terms and verified active business required'; END IF;
  RETURN NEW;
END; $fn$;
--> statement-breakpoint
CREATE TRIGGER partner_cap_app_write_guard BEFORE INSERT OR UPDATE OR DELETE ON partner_capability_applications FOR EACH ROW EXECUTE FUNCTION partner_cap_app_guard();
--> statement-breakpoint
CREATE TRIGGER partner_cap_app_no_truncate BEFORE TRUNCATE ON partner_capability_applications FOR EACH STATEMENT EXECUTE FUNCTION partner_cap_app_guard();
--> statement-breakpoint
-- No participation terms or applications seeded. No financial or legacy enrollment change.
--> statement-breakpoint
-- TRUNCATE denial must hold under session_replication_role = replica (0054/0055 convention): make both truncate triggers ENABLE ALWAYS. Additive; no row is touched.
ALTER TABLE partner_capability_terms ENABLE ALWAYS TRIGGER partner_cap_terms_no_truncate;
--> statement-breakpoint
ALTER TABLE partner_capability_applications ENABLE ALWAYS TRIGGER partner_cap_app_no_truncate;
