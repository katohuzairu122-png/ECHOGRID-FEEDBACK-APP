CREATE TABLE "community_business_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"reviewer_customer_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid,
	"purchase_event_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"body" text,
	"recommends" boolean,
	"state" text DEFAULT 'published' NOT NULL,
	"edited_at" timestamp with time zone,
	"state_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_business_reviews_handle_format" CHECK ("community_business_reviews"."handle" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "community_business_reviews_rating" CHECK ("community_business_reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "community_business_reviews_state_valid" CHECK ("community_business_reviews"."state" IN ('published','withdrawn','removed')),
	CONSTRAINT "community_business_reviews_body_length" CHECK ("community_business_reviews"."body" IS NULL OR char_length(btrim("community_business_reviews"."body")) BETWEEN 1 AND 1500),
	CONSTRAINT "community_business_reviews_body_plain_text" CHECK ("community_business_reviews"."body" IS NULL OR ("community_business_reviews"."body" !~ '[<>]' AND "community_business_reviews"."body" !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]'))
);
--> statement-breakpoint
ALTER TABLE "community_business_reviews" ADD CONSTRAINT "community_business_reviews_reviewer_customer_id_customers_id_fk" FOREIGN KEY ("reviewer_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_business_reviews" ADD CONSTRAINT "community_business_reviews_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_business_reviews" ADD CONSTRAINT "community_business_reviews_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_business_reviews" ADD CONSTRAINT "community_business_reviews_purchase_event_id_loyalty_purchase_events_id_fk" FOREIGN KEY ("purchase_event_id") REFERENCES "public"."loyalty_purchase_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_business_reviews_handle_uq" ON "community_business_reviews" USING btree ("handle");--> statement-breakpoint
CREATE UNIQUE INDEX "community_business_reviews_purchase_uq" ON "community_business_reviews" USING btree ("purchase_event_id");--> statement-breakpoint
CREATE INDEX "community_business_reviews_business_idx" ON "community_business_reviews" USING btree ("business_id","state","created_at","id");--> statement-breakpoint
CREATE INDEX "community_business_reviews_reviewer_idx" ON "community_business_reviews" USING btree ("reviewer_customer_id","created_at");
--> statement-breakpoint
CREATE FUNCTION community_business_reviews_verify_purchase() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ev RECORD;
BEGIN
  SELECT customer_id, business_id, branch_id, payment_status INTO ev FROM loyalty_purchase_events WHERE id = NEW.purchase_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'review needs an authoritative purchase' USING ERRCODE = 'check_violation';
  END IF;
  IF ev.customer_id <> NEW.reviewer_customer_id OR ev.business_id <> NEW.business_id THEN
    RAISE EXCEPTION 'purchase does not belong to this reviewer and business' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' AND ev.payment_status <> 'confirmed' THEN
    RAISE EXCEPTION 'purchase is not confirmed' USING ERRCODE = 'check_violation';
  END IF;
  NEW.branch_id := ev.branch_id;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER community_business_reviews_verify_purchase_trg BEFORE INSERT OR UPDATE OF purchase_event_id, reviewer_customer_id, business_id ON community_business_reviews
  FOR EACH ROW EXECUTE FUNCTION community_business_reviews_verify_purchase();
