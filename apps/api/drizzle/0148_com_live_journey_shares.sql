CREATE TABLE "community_journey_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"badge_award_id" uuid NOT NULL,
	"state" text DEFAULT 'shared' NOT NULL,
	"shared_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	CONSTRAINT "community_journey_shares_state_valid" CHECK ("community_journey_shares"."state" IN ('shared','withdrawn')),
	CONSTRAINT "community_journey_shares_withdrawn_stamp" CHECK (("community_journey_shares"."state" = 'withdrawn') = ("community_journey_shares"."withdrawn_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "community_journey_shares" ADD CONSTRAINT "community_journey_shares_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_journey_shares" ADD CONSTRAINT "community_journey_shares_badge_award_id_tentaship_badge_awards_id_fk" FOREIGN KEY ("badge_award_id") REFERENCES "public"."tentaship_badge_awards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_journey_shares_award_uq" ON "community_journey_shares" USING btree ("badge_award_id");--> statement-breakpoint
CREATE INDEX "community_journey_shares_customer_idx" ON "community_journey_shares" USING btree ("customer_id","state","shared_at");--> statement-breakpoint
CREATE FUNCTION community_journey_shares_verify() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM tentaship_badge_awards a WHERE a.id = NEW.badge_award_id AND a.participant_type = 'customer' AND a.customer_id = NEW.customer_id) THEN
    RAISE EXCEPTION 'only a customer''s own badge award can be shared' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER community_journey_shares_verify_trg BEFORE INSERT OR UPDATE OF customer_id, badge_award_id ON community_journey_shares FOR EACH ROW EXECUTE FUNCTION community_journey_shares_verify();
--> statement-breakpoint
CREATE TRIGGER community_journey_shares_no_truncate BEFORE TRUNCATE ON community_journey_shares FOR EACH STATEMENT EXECUTE FUNCTION community_deny_truncate();
--> statement-breakpoint
ALTER TABLE community_journey_shares ENABLE ALWAYS TRIGGER community_journey_shares_no_truncate;
