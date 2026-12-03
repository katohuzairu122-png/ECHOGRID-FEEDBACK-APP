CREATE TABLE "b2b_research_consent_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"consent_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_research_consent_events_type_check" CHECK (("b2b_research_consent_events"."event_type" = 'opted_in' AND "b2b_research_consent_events"."consent_version" = 'b2b-research-invitations-v1') OR ("b2b_research_consent_events"."event_type" = 'withdrawn' AND "b2b_research_consent_events"."consent_version" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "b2b_research_participations" (
	"business_id" uuid NOT NULL,
	"status" text DEFAULT 'opted_out' NOT NULL,
	"consent_version" text,
	"consented_by_user_id" uuid,
	"consented_at" timestamp with time zone,
	"withdrawn_by_user_id" uuid,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_research_participations_pk" PRIMARY KEY("business_id"),
	CONSTRAINT "b2b_research_participations_status_check" CHECK ("b2b_research_participations"."status" IN ('opted_in','opted_out')),
	CONSTRAINT "b2b_research_participations_consent_evidence_check" CHECK (("b2b_research_participations"."status" = 'opted_in' AND "b2b_research_participations"."consent_version" = 'b2b-research-invitations-v1' AND "b2b_research_participations"."consented_by_user_id" IS NOT NULL AND "b2b_research_participations"."consented_at" IS NOT NULL AND "b2b_research_participations"."withdrawn_by_user_id" IS NULL AND "b2b_research_participations"."withdrawn_at" IS NULL) OR ("b2b_research_participations"."status" = 'opted_out' AND "b2b_research_participations"."consent_version" IS NULL AND "b2b_research_participations"."consented_by_user_id" IS NULL AND "b2b_research_participations"."consented_at" IS NULL AND ("b2b_research_participations"."withdrawn_by_user_id" IS NULL) = ("b2b_research_participations"."withdrawn_at" IS NULL)))
);
--> statement-breakpoint
ALTER TABLE "b2b_research_consent_events" ADD CONSTRAINT "b2b_research_consent_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_consent_events" ADD CONSTRAINT "b2b_research_consent_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_participations" ADD CONSTRAINT "b2b_research_participations_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_participations" ADD CONSTRAINT "b2b_research_participations_consented_by_user_id_users_id_fk" FOREIGN KEY ("consented_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_research_participations" ADD CONSTRAINT "b2b_research_participations_withdrawn_by_user_id_users_id_fk" FOREIGN KEY ("withdrawn_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_research_consent_events_business_idx" ON "b2b_research_consent_events" USING btree ("business_id","created_at","id");--> statement-breakpoint
CREATE INDEX "b2b_research_participations_status_idx" ON "b2b_research_participations" USING btree ("status","updated_at");