CREATE TABLE "tcsa_evidence_consumptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"evidence_kind" text NOT NULL,
	"evidence_id" uuid NOT NULL,
	"consumed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tcsa_evidence_consumptions_kind_valid" CHECK ("tcsa_evidence_consumptions"."evidence_kind" IN ('referral','purchase','survey','community'))
);
--> statement-breakpoint
CREATE TABLE "tcsa_publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"audience" text NOT NULL,
	"segment_id" uuid,
	"survey_id" uuid,
	"template" text,
	"campaign_version" integer,
	"terms" jsonb,
	"status" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "tcsa_publications_id_business_uq" UNIQUE("id","business_id"),
	CONSTRAINT "tcsa_publications_audience_valid" CHECK ("tcsa_publications"."audience" IN ('business','community','network','public','segment')),
	CONSTRAINT "tcsa_publications_status_valid" CHECK ("tcsa_publications"."status" IN ('pending_review','active','closed')),
	CONSTRAINT "tcsa_publications_segment_shape" CHECK (("tcsa_publications"."audience" = 'segment') = ("tcsa_publications"."segment_id" IS NOT NULL)),
	CONSTRAINT "tcsa_publications_content_present" CHECK ("tcsa_publications"."survey_id" IS NOT NULL OR "tcsa_publications"."terms" IS NOT NULL),
	CONSTRAINT "tcsa_publications_campaign_shape" CHECK (("tcsa_publications"."terms" IS NULL) = ("tcsa_publications"."template" IS NULL) AND ("tcsa_publications"."terms" IS NULL) = ("tcsa_publications"."campaign_version" IS NULL)),
	CONSTRAINT "tcsa_publications_closed_shape" CHECK (("tcsa_publications"."status" = 'closed') = ("tcsa_publications"."closed_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "tcsa_ticket_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"purchase_id" uuid NOT NULL,
	"discount_minor" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tcsa_ticket_redemptions_discount_positive" CHECK ("tcsa_ticket_redemptions"."discount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "tcsa_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publication_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"state" text DEFAULT 'claimed' NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone,
	CONSTRAINT "tcsa_tickets_id_publication_uq" UNIQUE("id","publication_id"),
	CONSTRAINT "tcsa_tickets_state_valid" CHECK ("tcsa_tickets"."state" IN ('claimed','active','redeemed','expired','revoked')),
	CONSTRAINT "tcsa_tickets_timestamps_shape" CHECK (("tcsa_tickets"."state" <> 'redeemed' OR "tcsa_tickets"."redeemed_at" IS NOT NULL) AND ("tcsa_tickets"."state" NOT IN ('active','redeemed') OR "tcsa_tickets"."activated_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "tcsa_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"capability" text NOT NULL,
	"units" integer NOT NULL,
	"idempotency_key" text NOT NULL,
	"period" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tcsa_usage_events_units_positive" CHECK ("tcsa_usage_events"."units" > 0),
	CONSTRAINT "tcsa_usage_events_capability_valid" CHECK ("tcsa_usage_events"."capability" IN ('survey_publish','campaign_publish','campaign_trial','referral_ticket','product_promotion','combined_campaign','usage_expansion'))
);
--> statement-breakpoint
ALTER TABLE "tcsa_evidence_consumptions" ADD CONSTRAINT "tcsa_evidence_consumptions_publication_id_tcsa_publications_id_fk" FOREIGN KEY ("publication_id") REFERENCES "public"."tcsa_publications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_evidence_consumptions" ADD CONSTRAINT "tcsa_evidence_consumptions_ticket_id_tcsa_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tcsa_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publications" ADD CONSTRAINT "tcsa_publications_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publications" ADD CONSTRAINT "tcsa_publications_segment_id_business_segments_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."business_segments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publications" ADD CONSTRAINT "tcsa_publications_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_publications" ADD CONSTRAINT "tcsa_publications_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_ticket_redemptions" ADD CONSTRAINT "tcsa_ticket_redemptions_ticket_id_tcsa_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tcsa_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_ticket_redemptions" ADD CONSTRAINT "tcsa_ticket_redemptions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_ticket_redemptions" ADD CONSTRAINT "tcsa_ticket_redemptions_purchase_id_loyalty_purchase_events_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."loyalty_purchase_events"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_tickets" ADD CONSTRAINT "tcsa_tickets_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_tickets" ADD CONSTRAINT "tcsa_tickets_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_tickets" ADD CONSTRAINT "tcsa_tickets_publication_tenant_fk" FOREIGN KEY ("publication_id","business_id") REFERENCES "public"."tcsa_publications"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tcsa_usage_events" ADD CONSTRAINT "tcsa_usage_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_evidence_consumptions_once_uq" ON "tcsa_evidence_consumptions" USING btree ("publication_id","evidence_kind","evidence_id");--> statement-breakpoint
CREATE INDEX "tcsa_publications_business_status_idx" ON "tcsa_publications" USING btree ("business_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_ticket_redemptions_ticket_uq" ON "tcsa_ticket_redemptions" USING btree ("ticket_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_ticket_redemptions_purchase_uq" ON "tcsa_ticket_redemptions" USING btree ("business_id","purchase_id");--> statement-breakpoint
CREATE INDEX "tcsa_tickets_publication_customer_idx" ON "tcsa_tickets" USING btree ("publication_id","customer_id","state");--> statement-breakpoint
CREATE INDEX "tcsa_tickets_customer_idx" ON "tcsa_tickets" USING btree ("customer_id","business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tcsa_usage_events_business_key_uq" ON "tcsa_usage_events" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "tcsa_usage_events_period_idx" ON "tcsa_usage_events" USING btree ("business_id","period","capability");--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'TCSA_APPEND_ONLY: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_usage_events_append_only BEFORE UPDATE OR DELETE ON tcsa_usage_events FOR EACH ROW EXECUTE FUNCTION tcsa_append_only();
--> statement-breakpoint
CREATE TRIGGER tcsa_ticket_redemptions_append_only BEFORE UPDATE OR DELETE ON tcsa_ticket_redemptions FOR EACH ROW EXECUTE FUNCTION tcsa_append_only();
--> statement-breakpoint
CREATE TRIGGER tcsa_evidence_consumptions_append_only BEFORE UPDATE OR DELETE ON tcsa_evidence_consumptions FOR EACH ROW EXECUTE FUNCTION tcsa_append_only();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_publication_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: delete is not allowed'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.audience IS DISTINCT FROM OLD.audience
     OR NEW.segment_id IS DISTINCT FROM OLD.segment_id OR NEW.survey_id IS DISTINCT FROM OLD.survey_id OR NEW.template IS DISTINCT FROM OLD.template
     OR NEW.campaign_version IS DISTINCT FROM OLD.campaign_version OR NEW.terms IS DISTINCT FROM OLD.terms OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: only status and closed_at may change';
  END IF;
  IF OLD.status = 'closed' AND NEW.status <> 'closed' THEN RAISE EXCEPTION 'TCSA_PUBLICATION_IMMUTABLE: a closed publication stays closed'; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_publications_guard BEFORE UPDATE OR DELETE ON tcsa_publications FOR EACH ROW EXECUTE FUNCTION tcsa_publication_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_ticket_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'TCSA_TICKET_IMMUTABLE: delete is not allowed'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.publication_id IS DISTINCT FROM OLD.publication_id OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.claimed_at IS DISTINCT FROM OLD.claimed_at THEN
    RAISE EXCEPTION 'TCSA_TICKET_IMMUTABLE: identity columns cannot change';
  END IF;
  IF NOT ((OLD.state = 'claimed' AND NEW.state IN ('claimed','active','expired','revoked'))
       OR (OLD.state = 'active' AND NEW.state IN ('active','redeemed','expired','revoked'))
       OR (OLD.state = NEW.state AND OLD.state IN ('redeemed','expired','revoked'))) THEN
    RAISE EXCEPTION 'TCSA_TICKET_TRANSITION_NOT_ALLOWED: % to %', OLD.state, NEW.state;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_tickets_guard BEFORE UPDATE OR DELETE ON tcsa_tickets FOR EACH ROW EXECUTE FUNCTION tcsa_ticket_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_publication_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.segment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM business_segments s WHERE s.id = NEW.segment_id AND s.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: segment belongs to another business';
  END IF;
  IF NEW.survey_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM surveys s WHERE s.id = NEW.survey_id AND s.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: survey belongs to another business';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_publications_tenant_check_trg BEFORE INSERT ON tcsa_publications FOR EACH ROW EXECUTE FUNCTION tcsa_publication_tenant_check();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_redemption_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM tcsa_tickets t JOIN loyalty_purchase_events p ON p.id = NEW.purchase_id
    WHERE t.id = NEW.ticket_id AND t.business_id = NEW.business_id AND p.business_id = NEW.business_id AND p.customer_id = t.customer_id
  ) THEN
    RAISE EXCEPTION 'TCSA_TENANT_MISMATCH: ticket and purchase must belong to the same business and customer';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_ticket_redemptions_tenant_check_trg BEFORE INSERT ON tcsa_ticket_redemptions FOR EACH ROW EXECUTE FUNCTION tcsa_redemption_tenant_check();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION tcsa_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'TCSA_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER tcsa_usage_events_no_truncate BEFORE TRUNCATE ON tcsa_usage_events FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER tcsa_publications_no_truncate BEFORE TRUNCATE ON tcsa_publications FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER tcsa_tickets_no_truncate BEFORE TRUNCATE ON tcsa_tickets FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER tcsa_ticket_redemptions_no_truncate BEFORE TRUNCATE ON tcsa_ticket_redemptions FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
CREATE TRIGGER tcsa_evidence_consumptions_no_truncate BEFORE TRUNCATE ON tcsa_evidence_consumptions FOR EACH STATEMENT EXECUTE FUNCTION tcsa_truncate_denied();
--> statement-breakpoint
ALTER TABLE tcsa_usage_events ENABLE ALWAYS TRIGGER tcsa_usage_events_no_truncate;
--> statement-breakpoint
ALTER TABLE tcsa_publications ENABLE ALWAYS TRIGGER tcsa_publications_no_truncate;
--> statement-breakpoint
ALTER TABLE tcsa_tickets ENABLE ALWAYS TRIGGER tcsa_tickets_no_truncate;
--> statement-breakpoint
ALTER TABLE tcsa_ticket_redemptions ENABLE ALWAYS TRIGGER tcsa_ticket_redemptions_no_truncate;
--> statement-breakpoint
ALTER TABLE tcsa_evidence_consumptions ENABLE ALWAYS TRIGGER tcsa_evidence_consumptions_no_truncate;
