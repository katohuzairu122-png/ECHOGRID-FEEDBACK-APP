CREATE TABLE "b2b_commercial_blocks" (
	"blocker_business_id" uuid NOT NULL,
	"blocked_business_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_commercial_blocks_blocker_business_id_blocked_business_id_pk" PRIMARY KEY("blocker_business_id","blocked_business_id"),
	CONSTRAINT "b2b_commercial_blocks_distinct_check" CHECK ("b2b_commercial_blocks"."blocker_business_id" <> "b2b_commercial_blocks"."blocked_business_id")
);
--> statement-breakpoint
CREATE TABLE "b2b_inquiries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"requester_business_id" uuid NOT NULL,
	"recipient_business_id" uuid NOT NULL,
	"listing_id" uuid,
	"opened_by" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_by" uuid,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_inquiries_distinct_check" CHECK ("b2b_inquiries"."requester_business_id" <> "b2b_inquiries"."recipient_business_id"),
	CONSTRAINT "b2b_inquiries_status_check" CHECK ("b2b_inquiries"."status" IN ('open', 'closed')),
	CONSTRAINT "b2b_inquiries_close_check" CHECK (("b2b_inquiries"."status" = 'closed' AND "b2b_inquiries"."closed_at" IS NOT NULL AND "b2b_inquiries"."closed_by" IS NOT NULL) OR ("b2b_inquiries"."status" = 'open' AND "b2b_inquiries"."closed_at" IS NULL AND "b2b_inquiries"."closed_by" IS NULL)),
	CONSTRAINT "b2b_inquiries_retry_key_check" CHECK ("b2b_inquiries"."idempotency_key" ~ '^[A-Za-z0-9._:-]{8,128}$')
);
--> statement-breakpoint
CREATE TABLE "b2b_inquiry_preferences" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "b2b_abuse_reports" DROP CONSTRAINT "b2b_abuse_reports_resource_valid";--> statement-breakpoint
ALTER TABLE "b2b_notifications" DROP CONSTRAINT "b2b_notifications_event_type_valid";--> statement-breakpoint
ALTER TABLE "b2b_notifications" DROP CONSTRAINT "b2b_notifications_resource_type_valid";--> statement-breakpoint
ALTER TABLE "b2b_message_reads" ALTER COLUMN "partnership_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "b2b_messages" ALTER COLUMN "partnership_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "b2b_message_reads" ADD COLUMN "inquiry_id" uuid;--> statement-breakpoint
ALTER TABLE "b2b_messages" ADD COLUMN "inquiry_id" uuid;--> statement-breakpoint
ALTER TABLE "b2b_commercial_blocks" ADD CONSTRAINT "b2b_commercial_blocks_blocker_business_id_businesses_id_fk" FOREIGN KEY ("blocker_business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_blocks" ADD CONSTRAINT "b2b_commercial_blocks_blocked_business_id_businesses_id_fk" FOREIGN KEY ("blocked_business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_blocks" ADD CONSTRAINT "b2b_commercial_blocks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiries" ADD CONSTRAINT "b2b_inquiries_requester_business_id_businesses_id_fk" FOREIGN KEY ("requester_business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiries" ADD CONSTRAINT "b2b_inquiries_recipient_business_id_businesses_id_fk" FOREIGN KEY ("recipient_business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiries" ADD CONSTRAINT "b2b_inquiries_listing_id_b2b_commercial_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."b2b_commercial_listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiries" ADD CONSTRAINT "b2b_inquiries_opened_by_users_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiries" ADD CONSTRAINT "b2b_inquiries_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiry_preferences" ADD CONSTRAINT "b2b_inquiry_preferences_business_id_b2b_commercial_profiles_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."b2b_commercial_profiles"("business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_inquiry_preferences" ADD CONSTRAINT "b2b_inquiry_preferences_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_commercial_blocks_reverse_idx" ON "b2b_commercial_blocks" USING btree ("blocked_business_id","blocker_business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_inquiries_request_retry_uq" ON "b2b_inquiries" USING btree ("requester_business_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_inquiries_one_open_pair_uq" ON "b2b_inquiries" USING btree (LEAST("requester_business_id", "recipient_business_id"),GREATEST("requester_business_id", "recipient_business_id")) WHERE "b2b_inquiries"."status" = 'open';--> statement-breakpoint
CREATE INDEX "b2b_inquiries_requester_created_idx" ON "b2b_inquiries" USING btree ("requester_business_id","created_at");--> statement-breakpoint
CREATE INDEX "b2b_inquiries_recipient_created_idx" ON "b2b_inquiries" USING btree ("recipient_business_id","created_at");--> statement-breakpoint
ALTER TABLE "b2b_message_reads" ADD CONSTRAINT "b2b_message_reads_inquiry_id_b2b_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."b2b_inquiries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_messages" ADD CONSTRAINT "b2b_messages_inquiry_id_b2b_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."b2b_inquiries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_message_reads_inquiry_idx" ON "b2b_message_reads" USING btree ("inquiry_id","business_id","user_id");--> statement-breakpoint
CREATE INDEX "b2b_messages_inquiry_idx" ON "b2b_messages" USING btree ("inquiry_id","created_at","id");--> statement-breakpoint
ALTER TABLE "b2b_abuse_reports" ADD CONSTRAINT "b2b_abuse_reports_resource_valid" CHECK ("b2b_abuse_reports"."resource_type" IN ('business','request','partnership','message','proposal','inquiry'));--> statement-breakpoint
ALTER TABLE "b2b_message_reads" ADD CONSTRAINT "b2b_message_reads_conversation_scope" CHECK (("b2b_message_reads"."partnership_id" IS NULL) <> ("b2b_message_reads"."inquiry_id" IS NULL));--> statement-breakpoint
ALTER TABLE "b2b_messages" ADD CONSTRAINT "b2b_messages_conversation_scope" CHECK (("b2b_messages"."partnership_id" IS NULL) <> ("b2b_messages"."inquiry_id" IS NULL));--> statement-breakpoint
ALTER TABLE "b2b_notifications" ADD CONSTRAINT "b2b_notifications_event_type_valid" CHECK ("b2b_notifications"."event_type" IN ('request_received','request_accepted','request_rejected','request_cancelled','request_expired','partnership_established','partnership_terminated','message_received','proposal_received','proposal_responded','moderation_action','inquiry_received','inquiry_reply','inquiry_closed'));--> statement-breakpoint
ALTER TABLE "b2b_notifications" ADD CONSTRAINT "b2b_notifications_resource_type_valid" CHECK ("b2b_notifications"."resource_type" IN ('request','partnership','message','proposal','moderation','inquiry'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_message_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'B2B_MESSAGE_IMMUTABLE' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF NEW.inquiry_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM b2b_inquiries i WHERE i.id=NEW.inquiry_id AND i.status='open'
      AND NEW.sender_business_id IN (i.requester_business_id,i.recipient_business_id)) THEN
      RAISE EXCEPTION 'B2B_MESSAGE_REQUIRES_OPEN_INQUIRY' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM b2b_partnerships p WHERE p.id=NEW.partnership_id AND p.status='active'
      AND NEW.sender_business_id IN (p.business_a_id,p.business_b_id)) THEN
    RAISE EXCEPTION 'B2B_MESSAGE_REQUIRES_ACTIVE_PARTNERSHIP' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION b2b_inquiry_read_scope_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.inquiry_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM b2b_inquiries i JOIN b2b_messages m ON m.inquiry_id=i.id
    WHERE i.id=NEW.inquiry_id AND m.id=NEW.message_id
      AND NEW.business_id IN (i.requester_business_id,i.recipient_business_id)
      AND m.sender_business_id <> NEW.business_id
  ) THEN RAISE EXCEPTION 'B2B_INQUIRY_READ_SCOPE_INVALID' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER b2b_inquiry_read_scope BEFORE INSERT ON b2b_message_reads FOR EACH ROW EXECUTE FUNCTION b2b_inquiry_read_scope_guard();
--> statement-breakpoint
ALTER TABLE b2b_message_reads ENABLE ALWAYS TRIGGER b2b_inquiry_read_scope;
--> statement-breakpoint
CREATE FUNCTION b2b_inquiry_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'B2B_INQUIRY_HISTORY_PRESERVED' USING ERRCODE = 'integrity_constraint_violation'; END IF;
  IF OLD.status <> 'open' OR NEW.status <> 'closed'
     OR (to_jsonb(OLD) - 'status' - 'closed_by' - 'closed_at') IS DISTINCT FROM (to_jsonb(NEW) - 'status' - 'closed_by' - 'closed_at') THEN
    RAISE EXCEPTION 'B2B_INQUIRY_TRANSITION_DENIED' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER b2b_inquiries_history BEFORE UPDATE OR DELETE ON b2b_inquiries FOR EACH ROW EXECUTE FUNCTION b2b_inquiry_history_guard();
--> statement-breakpoint
CREATE TRIGGER b2b_inquiries_no_truncate BEFORE TRUNCATE ON b2b_inquiries FOR EACH STATEMENT EXECUTE FUNCTION b2b_no_truncate();
--> statement-breakpoint
ALTER TABLE b2b_inquiries ENABLE ALWAYS TRIGGER b2b_inquiries_history;
--> statement-breakpoint
ALTER TABLE b2b_inquiries ENABLE ALWAYS TRIGGER b2b_inquiries_no_truncate;
