CREATE TABLE "loyalty_starter_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"reward_id" uuid,
	"step" text DEFAULT 'earning' NOT NULL,
	"identity" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "loyalty_starter_drafts_step_check" CHECK ("loyalty_starter_drafts"."step" IN ('earning','reward','identity','costs','preview','activate'))
);
--> statement-breakpoint
ALTER TABLE "loyalty_starter_drafts" ADD CONSTRAINT "loyalty_starter_drafts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_starter_drafts" ADD CONSTRAINT "loyalty_starter_drafts_programme_business_fk" FOREIGN KEY ("program_id","business_id") REFERENCES "public"."loyalty_programs"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_starter_drafts_programme_uq" ON "loyalty_starter_drafts" USING btree ("program_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_starter_drafts_one_open_per_business_uq" ON "loyalty_starter_drafts" USING btree ("business_id") WHERE "loyalty_starter_drafts"."completed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "loyalty_starter_drafts_business_idx" ON "loyalty_starter_drafts" USING btree ("business_id");