CREATE TABLE "promotion_award_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"promotion_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"source_purchase_id" uuid NOT NULL,
	"award_key" text NOT NULL,
	"points" integer NOT NULL,
	"policy_version" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"reversed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotion_award_records_points_check" CHECK ("promotion_award_records"."points" BETWEEN 1 AND 1000000),
	CONSTRAINT "promotion_award_records_status_check" CHECK ("promotion_award_records"."status" IN ('active', 'reversed') AND (("promotion_award_records"."status" = 'reversed') = ("promotion_award_records"."reversed_at" IS NOT NULL)))
);
--> statement-breakpoint
CREATE TABLE "promotions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"definition" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "promotions_status_check" CHECK ("promotions"."status" IN ('draft', 'active', 'paused', 'ended')),
	CONSTRAINT "promotions_kind_check" CHECK ("promotions"."kind" IN ('points_multiplier', 'fixed_bonus')),
	CONSTRAINT "promotions_name_check" CHECK (char_length("promotions"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
ALTER TABLE "promotion_award_records" ADD CONSTRAINT "promotion_award_records_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_award_records" ADD CONSTRAINT "promotion_award_records_promotion_id_promotions_id_fk" FOREIGN KEY ("promotion_id") REFERENCES "public"."promotions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_award_records" ADD CONSTRAINT "promotion_award_records_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotion_award_records" ADD CONSTRAINT "promotion_award_records_source_purchase_id_loyalty_purchase_events_id_fk" FOREIGN KEY ("source_purchase_id") REFERENCES "public"."loyalty_purchase_events"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_award_records_business_key_uq" ON "promotion_award_records" USING btree ("business_id","award_key");--> statement-breakpoint
CREATE UNIQUE INDEX "promotion_award_records_promotion_purchase_uq" ON "promotion_award_records" USING btree ("promotion_id","source_purchase_id");--> statement-breakpoint
CREATE INDEX "promotion_award_records_promotion_customer_idx" ON "promotion_award_records" USING btree ("promotion_id","customer_id","status");--> statement-breakpoint
CREATE INDEX "promotion_award_records_purchase_idx" ON "promotion_award_records" USING btree ("source_purchase_id");--> statement-breakpoint
CREATE INDEX "promotions_business_status_idx" ON "promotions" USING btree ("business_id","status");--> statement-breakpoint
CREATE FUNCTION promotions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'promotions are never deleted or truncated (end them instead)';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'promotion identity is immutable';
  END IF;
  IF OLD.status <> 'draft' AND (NEW.definition <> OLD.definition OR NEW.kind <> OLD.kind OR NEW.name <> OLD.name) THEN
    RAISE EXCEPTION 'a promotion definition is immutable once it leaves draft';
  END IF;
  IF OLD.status = 'ended' AND NEW.status <> 'ended' THEN
    RAISE EXCEPTION 'an ended promotion is final';
  END IF;
  IF NEW.status = 'draft' AND OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'a promotion cannot return to draft';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION promotion_award_records_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'promotion award records are never deleted or truncated';
  END IF;
  IF OLD.status = 'reversed' THEN
    RAISE EXCEPTION 'a reversed promotion award is final';
  END IF;
  IF NEW.status <> 'reversed' OR NEW.id <> OLD.id OR NEW.business_id <> OLD.business_id OR NEW.promotion_id <> OLD.promotion_id OR NEW.customer_id <> OLD.customer_id
     OR NEW.source_purchase_id <> OLD.source_purchase_id OR NEW.award_key <> OLD.award_key OR NEW.points <> OLD.points OR NEW.policy_version <> OLD.policy_version OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'a promotion award record can only be reversed';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION promotion_award_records_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM promotions p WHERE p.id = NEW.promotion_id AND p.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a promotion award must belong to the same business as its promotion';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM loyalty_purchase_events e WHERE e.id = NEW.source_purchase_id AND e.business_id = NEW.business_id AND e.customer_id = NEW.customer_id) THEN
    RAISE EXCEPTION 'a promotion award must reference a purchase of the same business and customer';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER promotions_guard_trg BEFORE UPDATE OR DELETE ON promotions FOR EACH ROW EXECUTE FUNCTION promotions_guard();
--> statement-breakpoint
ALTER TABLE promotions ENABLE ALWAYS TRIGGER promotions_guard_trg;
--> statement-breakpoint
CREATE TRIGGER promotions_no_truncate BEFORE TRUNCATE ON promotions FOR EACH STATEMENT EXECUTE FUNCTION promotions_guard();
--> statement-breakpoint
ALTER TABLE promotions ENABLE ALWAYS TRIGGER promotions_no_truncate;
--> statement-breakpoint
CREATE TRIGGER promotion_award_records_guard_trg BEFORE UPDATE OR DELETE ON promotion_award_records FOR EACH ROW EXECUTE FUNCTION promotion_award_records_guard();
--> statement-breakpoint
ALTER TABLE promotion_award_records ENABLE ALWAYS TRIGGER promotion_award_records_guard_trg;
--> statement-breakpoint
CREATE TRIGGER promotion_award_records_no_truncate BEFORE TRUNCATE ON promotion_award_records FOR EACH STATEMENT EXECUTE FUNCTION promotion_award_records_guard();
--> statement-breakpoint
ALTER TABLE promotion_award_records ENABLE ALWAYS TRIGGER promotion_award_records_no_truncate;
--> statement-breakpoint
CREATE TRIGGER promotion_award_records_tenant_check_trg BEFORE INSERT ON promotion_award_records FOR EACH ROW EXECUTE FUNCTION promotion_award_records_tenant_check();
--> statement-breakpoint
ALTER TABLE promotion_award_records ENABLE ALWAYS TRIGGER promotion_award_records_tenant_check_trg;
