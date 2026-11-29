CREATE TABLE "b2b_partner_marketing_consent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"partnership_id" uuid NOT NULL,
	"consenting_business_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"consent_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_partner_marketing_consent_events_type_check" CHECK (("b2b_partner_marketing_consent_events"."event_type" = 'opted_in' AND "b2b_partner_marketing_consent_events"."consent_version" = 'b2b-partner-marketing-nonfinancial-v1') OR ("b2b_partner_marketing_consent_events"."event_type" = 'withdrawn' AND "b2b_partner_marketing_consent_events"."consent_version" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "b2b_partner_marketing_preferences" (
	"partnership_id" uuid NOT NULL,
	"consenting_business_id" uuid NOT NULL,
	"business_a_id" uuid NOT NULL,
	"business_b_id" uuid NOT NULL,
	"status" text NOT NULL,
	"consent_version" text,
	"consented_by_user_id" uuid,
	"consented_at" timestamp with time zone,
	"withdrawn_by_user_id" uuid,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_partner_marketing_preferences_pk" PRIMARY KEY("partnership_id","consenting_business_id"),
	CONSTRAINT "b2b_partner_marketing_preferences_membership_check" CHECK ("b2b_partner_marketing_preferences"."business_a_id" < "b2b_partner_marketing_preferences"."business_b_id" AND "b2b_partner_marketing_preferences"."consenting_business_id" IN ("b2b_partner_marketing_preferences"."business_a_id", "b2b_partner_marketing_preferences"."business_b_id")),
	CONSTRAINT "b2b_partner_marketing_preferences_status_check" CHECK ("b2b_partner_marketing_preferences"."status" IN ('opted_in','opted_out')),
	CONSTRAINT "b2b_partner_marketing_preferences_consent_check" CHECK (("b2b_partner_marketing_preferences"."status" = 'opted_in' AND "b2b_partner_marketing_preferences"."consent_version" = 'b2b-partner-marketing-nonfinancial-v1' AND "b2b_partner_marketing_preferences"."consented_by_user_id" IS NOT NULL AND "b2b_partner_marketing_preferences"."consented_at" IS NOT NULL AND "b2b_partner_marketing_preferences"."withdrawn_by_user_id" IS NULL AND "b2b_partner_marketing_preferences"."withdrawn_at" IS NULL) OR ("b2b_partner_marketing_preferences"."status" = 'opted_out' AND "b2b_partner_marketing_preferences"."consent_version" IS NULL AND "b2b_partner_marketing_preferences"."consented_by_user_id" IS NULL AND "b2b_partner_marketing_preferences"."consented_at" IS NULL AND ("b2b_partner_marketing_preferences"."withdrawn_by_user_id" IS NULL) = ("b2b_partner_marketing_preferences"."withdrawn_at" IS NULL)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "b2b_partnerships_id_business_b_uq" ON "b2b_partnerships" USING btree ("id","business_b_id");--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_consent_events" ADD CONSTRAINT "b2b_partner_marketing_consent_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_consent_events" ADD CONSTRAINT "b2b_partner_marketing_consent_events_preference_fk" FOREIGN KEY ("partnership_id","consenting_business_id") REFERENCES "public"."b2b_partner_marketing_preferences"("partnership_id","consenting_business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_preferences" ADD CONSTRAINT "b2b_partner_marketing_preferences_consented_by_user_id_users_id_fk" FOREIGN KEY ("consented_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_preferences" ADD CONSTRAINT "b2b_partner_marketing_preferences_withdrawn_by_user_id_users_id_fk" FOREIGN KEY ("withdrawn_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_preferences" ADD CONSTRAINT "b2b_partner_marketing_preferences_partnership_a_fk" FOREIGN KEY ("partnership_id","business_a_id") REFERENCES "public"."b2b_partnerships"("id","business_a_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_partner_marketing_preferences" ADD CONSTRAINT "b2b_partner_marketing_preferences_partnership_b_fk" FOREIGN KEY ("partnership_id","business_b_id") REFERENCES "public"."b2b_partnerships"("id","business_b_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_partner_marketing_consent_events_preference_idx" ON "b2b_partner_marketing_consent_events" USING btree ("partnership_id","consenting_business_id","created_at","id");--> statement-breakpoint
CREATE INDEX "b2b_partner_marketing_preferences_status_idx" ON "b2b_partner_marketing_preferences" USING btree ("status","updated_at");--> statement-breakpoint
CREATE OR REPLACE FUNCTION b2b_partner_marketing_consent_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'B2B partner-marketing consent evidence is append-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER b2b_partner_marketing_consent_events_append_only BEFORE UPDATE OR DELETE ON b2b_partner_marketing_consent_events FOR EACH ROW EXECUTE FUNCTION b2b_partner_marketing_consent_events_append_only();--> statement-breakpoint
CREATE TRIGGER b2b_partner_marketing_consent_events_no_truncate BEFORE TRUNCATE ON b2b_partner_marketing_consent_events FOR EACH STATEMENT EXECUTE FUNCTION b2b_partner_marketing_consent_events_append_only();
--> statement-breakpoint
ALTER TABLE b2b_partner_marketing_consent_events ENABLE ALWAYS TRIGGER b2b_partner_marketing_consent_events_no_truncate;
