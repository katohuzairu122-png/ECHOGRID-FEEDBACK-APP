CREATE TABLE "business_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rules" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_segments_status_check" CHECK ("business_segments"."status" IN ('active','archived'))
);
--> statement-breakpoint
ALTER TABLE "business_segments" ADD CONSTRAINT "business_segments_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_segments_active_name_uq" ON "business_segments" USING btree ("business_id",lower("name")) WHERE "business_segments"."status" = 'active';--> statement-breakpoint
CREATE INDEX "business_segments_business_idx" ON "business_segments" USING btree ("business_id","status");