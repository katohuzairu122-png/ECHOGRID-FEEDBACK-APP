CREATE TABLE "community_review_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"review_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"responder_user_id" uuid,
	"body" text NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	"edited_at" timestamp with time zone,
	"state_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_review_responses_handle_format" CHECK ("community_review_responses"."handle" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "community_review_responses_state_valid" CHECK ("community_review_responses"."state" IN ('published','withdrawn','removed')),
	CONSTRAINT "community_review_responses_body_length" CHECK (char_length(btrim("community_review_responses"."body")) BETWEEN 1 AND 1000),
	CONSTRAINT "community_review_responses_body_plain_text" CHECK ("community_review_responses"."body" !~ '[<>]' AND "community_review_responses"."body" !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]')
);
--> statement-breakpoint
ALTER TABLE "community_content_reports" DROP CONSTRAINT "community_reports_one_subject";--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD COLUMN "response_id" uuid;--> statement-breakpoint
ALTER TABLE "community_review_responses" ADD CONSTRAINT "community_review_responses_review_id_community_business_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."community_business_reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_review_responses" ADD CONSTRAINT "community_review_responses_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_review_responses" ADD CONSTRAINT "community_review_responses_responder_user_id_users_id_fk" FOREIGN KEY ("responder_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_review_responses_handle_uq" ON "community_review_responses" USING btree ("handle");--> statement-breakpoint
CREATE UNIQUE INDEX "community_review_responses_review_uq" ON "community_review_responses" USING btree ("review_id");--> statement-breakpoint
CREATE INDEX "community_review_responses_business_idx" ON "community_review_responses" USING btree ("business_id","state","created_at");--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_content_reports_response_id_community_review_responses_id_fk" FOREIGN KEY ("response_id") REFERENCES "public"."community_review_responses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_reports_open_response_uq" ON "community_content_reports" USING btree ("reporter_customer_id","response_id") WHERE "community_content_reports"."status" = 'open' AND "community_content_reports"."response_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "community_reports_response_idx" ON "community_content_reports" USING btree ("response_id");--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_reports_one_subject" CHECK (("community_content_reports"."post_id" IS NOT NULL)::int + ("community_content_reports"."comment_id" IS NOT NULL)::int + ("community_content_reports"."review_id" IS NOT NULL)::int + ("community_content_reports"."response_id" IS NOT NULL)::int = 1);--> statement-breakpoint
CREATE FUNCTION community_review_responses_verify() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r community_business_reviews%ROWTYPE;
BEGIN
  SELECT * INTO r FROM community_business_reviews WHERE id = NEW.review_id;
  IF NOT FOUND OR r.business_id <> NEW.business_id THEN
    RAISE EXCEPTION 'a response must answer a review of the same business' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'INSERT' AND r.state <> 'published' THEN
    RAISE EXCEPTION 'only a published review can receive a response' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER community_review_responses_verify_trg BEFORE INSERT OR UPDATE OF review_id, business_id ON community_review_responses
  FOR EACH ROW EXECUTE FUNCTION community_review_responses_verify();
--> statement-breakpoint
CREATE TRIGGER community_review_responses_no_truncate BEFORE TRUNCATE ON community_review_responses FOR EACH STATEMENT EXECUTE FUNCTION community_deny_truncate();
--> statement-breakpoint
ALTER TABLE community_review_responses ENABLE ALWAYS TRIGGER community_review_responses_no_truncate;
