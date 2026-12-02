CREATE TABLE "communication_campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"channel" text NOT NULL,
	"subject" text,
	"body" text NOT NULL,
	"audience" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_for" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "communication_campaigns_status_check" CHECK ("communication_campaigns"."status" IN ('draft', 'scheduled', 'sending', 'completed', 'cancelled')),
	CONSTRAINT "communication_campaigns_channel_check" CHECK ("communication_campaigns"."channel" IN ('email', 'sms', 'whatsapp')),
	CONSTRAINT "communication_campaigns_name_check" CHECK (char_length("communication_campaigns"."name") BETWEEN 1 AND 80),
	CONSTRAINT "communication_campaigns_body_check" CHECK (char_length("communication_campaigns"."body") BETWEEN 1 AND 1000),
	CONSTRAINT "communication_campaigns_subject_check" CHECK ("communication_campaigns"."subject" IS NULL OR char_length("communication_campaigns"."subject") BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "communication_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"block_reasons" text[],
	"attempts" integer DEFAULT 0 NOT NULL,
	"provider_ref" text,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_attempt_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "communication_deliveries_status_check" CHECK ("communication_deliveries"."status" IN ('queued', 'sent', 'blocked', 'failed', 'cancelled')),
	CONSTRAINT "communication_deliveries_attempts_check" CHECK ("communication_deliveries"."attempts" BETWEEN 0 AND 5),
	CONSTRAINT "communication_deliveries_finished_check" CHECK (("communication_deliveries"."status" = 'queued') = ("communication_deliveries"."finished_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "communication_policies" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"frequency_max" integer NOT NULL,
	"frequency_window_hours" integer NOT NULL,
	"enabled_channels" text[] NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "communication_policies_max_check" CHECK ("communication_policies"."frequency_max" BETWEEN 1 AND 50),
	CONSTRAINT "communication_policies_window_check" CHECK ("communication_policies"."frequency_window_hours" BETWEEN 1 AND 720),
	CONSTRAINT "communication_policies_channels_check" CHECK ("communication_policies"."enabled_channels" <@ ARRAY['email', 'sms', 'whatsapp']::text[])
);
--> statement-breakpoint
CREATE TABLE "communication_suppressions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "communication_suppressions_channel_check" CHECK ("communication_suppressions"."channel" IN ('email', 'sms', 'whatsapp')),
	CONSTRAINT "communication_suppressions_reason_check" CHECK ("communication_suppressions"."reason" IN ('opt_out', 'bounce', 'complaint', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "communication_campaigns" ADD CONSTRAINT "communication_campaigns_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_deliveries" ADD CONSTRAINT "communication_deliveries_campaign_id_communication_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."communication_campaigns"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_deliveries" ADD CONSTRAINT "communication_deliveries_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_deliveries" ADD CONSTRAINT "communication_deliveries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_policies" ADD CONSTRAINT "communication_policies_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_suppressions" ADD CONSTRAINT "communication_suppressions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "communication_suppressions" ADD CONSTRAINT "communication_suppressions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "communication_campaigns_business_status_idx" ON "communication_campaigns" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "communication_campaigns_due_idx" ON "communication_campaigns" USING btree ("scheduled_for") WHERE "communication_campaigns"."status" = 'scheduled';--> statement-breakpoint
CREATE UNIQUE INDEX "communication_deliveries_campaign_customer_uq" ON "communication_deliveries" USING btree ("campaign_id","customer_id");--> statement-breakpoint
CREATE INDEX "communication_deliveries_business_sent_idx" ON "communication_deliveries" USING btree ("business_id","finished_at");--> statement-breakpoint
CREATE INDEX "communication_deliveries_customer_idx" ON "communication_deliveries" USING btree ("business_id","customer_id","finished_at");--> statement-breakpoint
CREATE UNIQUE INDEX "communication_suppressions_uq" ON "communication_suppressions" USING btree ("business_id","customer_id","channel");--> statement-breakpoint
CREATE FUNCTION communication_policies_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'communication rows are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id THEN
    RAISE EXCEPTION 'communication_policies ownership is immutable';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION communication_suppressions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'communication_suppressions is append-only';
END
$$;
--> statement-breakpoint
CREATE FUNCTION communication_campaigns_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'communication rows are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'communication_campaigns ownership is immutable';
  END IF;
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'a finished communication campaign cannot change';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.name <> OLD.name OR NEW.channel <> OLD.channel OR NEW.subject IS DISTINCT FROM OLD.subject OR NEW.body <> OLD.body OR NEW.audience <> OLD.audience) THEN
    RAISE EXCEPTION 'a communication campaign cannot change once it has left draft (create a new one)';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'draft' AND NEW.status IN ('scheduled', 'cancelled'))
    OR (OLD.status = 'scheduled' AND NEW.status IN ('sending', 'cancelled'))
    OR (OLD.status = 'sending' AND NEW.status IN ('completed', 'cancelled'))) THEN
    RAISE EXCEPTION 'invalid communication campaign status transition % -> %', OLD.status, NEW.status;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION communication_deliveries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'communication rows are never deleted or truncated';
  END IF;
  IF NEW.campaign_id <> OLD.campaign_id OR NEW.business_id <> OLD.business_id OR NEW.customer_id <> OLD.customer_id OR NEW.channel <> OLD.channel OR NEW.queued_at <> OLD.queued_at THEN
    RAISE EXCEPTION 'communication_deliveries identity is immutable';
  END IF;
  IF OLD.status <> 'queued' THEN
    RAISE EXCEPTION 'a finished communication delivery cannot change';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION communication_deliveries_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM communication_campaigns c WHERE c.id = NEW.campaign_id AND c.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a communication delivery must belong to the same business as its campaign';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER communication_policies_guard_trg BEFORE UPDATE OR DELETE ON communication_policies FOR EACH ROW EXECUTE FUNCTION communication_policies_guard();
--> statement-breakpoint
ALTER TABLE communication_policies ENABLE ALWAYS TRIGGER communication_policies_guard_trg;
--> statement-breakpoint
CREATE TRIGGER communication_policies_no_truncate BEFORE TRUNCATE ON communication_policies FOR EACH STATEMENT EXECUTE FUNCTION communication_policies_guard();
--> statement-breakpoint
ALTER TABLE communication_policies ENABLE ALWAYS TRIGGER communication_policies_no_truncate;
--> statement-breakpoint
CREATE TRIGGER communication_suppressions_guard_trg BEFORE UPDATE OR DELETE ON communication_suppressions FOR EACH ROW EXECUTE FUNCTION communication_suppressions_guard();
--> statement-breakpoint
ALTER TABLE communication_suppressions ENABLE ALWAYS TRIGGER communication_suppressions_guard_trg;
--> statement-breakpoint
CREATE TRIGGER communication_suppressions_no_truncate BEFORE TRUNCATE ON communication_suppressions FOR EACH STATEMENT EXECUTE FUNCTION communication_suppressions_guard();
--> statement-breakpoint
ALTER TABLE communication_suppressions ENABLE ALWAYS TRIGGER communication_suppressions_no_truncate;
--> statement-breakpoint
CREATE TRIGGER communication_campaigns_guard_trg BEFORE UPDATE OR DELETE ON communication_campaigns FOR EACH ROW EXECUTE FUNCTION communication_campaigns_guard();
--> statement-breakpoint
ALTER TABLE communication_campaigns ENABLE ALWAYS TRIGGER communication_campaigns_guard_trg;
--> statement-breakpoint
CREATE TRIGGER communication_campaigns_no_truncate BEFORE TRUNCATE ON communication_campaigns FOR EACH STATEMENT EXECUTE FUNCTION communication_campaigns_guard();
--> statement-breakpoint
ALTER TABLE communication_campaigns ENABLE ALWAYS TRIGGER communication_campaigns_no_truncate;
--> statement-breakpoint
CREATE TRIGGER communication_deliveries_guard_trg BEFORE UPDATE OR DELETE ON communication_deliveries FOR EACH ROW EXECUTE FUNCTION communication_deliveries_guard();
--> statement-breakpoint
ALTER TABLE communication_deliveries ENABLE ALWAYS TRIGGER communication_deliveries_guard_trg;
--> statement-breakpoint
CREATE TRIGGER communication_deliveries_no_truncate BEFORE TRUNCATE ON communication_deliveries FOR EACH STATEMENT EXECUTE FUNCTION communication_deliveries_guard();
--> statement-breakpoint
ALTER TABLE communication_deliveries ENABLE ALWAYS TRIGGER communication_deliveries_no_truncate;
--> statement-breakpoint
CREATE TRIGGER communication_deliveries_tenant_check_trg BEFORE INSERT ON communication_deliveries FOR EACH ROW EXECUTE FUNCTION communication_deliveries_tenant_check();
--> statement-breakpoint
ALTER TABLE communication_deliveries ENABLE ALWAYS TRIGGER communication_deliveries_tenant_check_trg;
