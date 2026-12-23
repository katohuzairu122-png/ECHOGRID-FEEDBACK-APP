CREATE TABLE "platform_segment_versions" (
	"segment_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"rules" jsonb NOT NULL,
	"changed_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_segment_versions_segment_id_version_pk" PRIMARY KEY("segment_id","version")
);
--> statement-breakpoint
CREATE TABLE "platform_segments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"audience" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rules" jsonb NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_segments_audience_check" CHECK ("platform_segments"."audience" IN ('business','customer')),
	CONSTRAINT "platform_segments_status_check" CHECK ("platform_segments"."status" IN ('active','archived'))
);
--> statement-breakpoint
ALTER TABLE "platform_segment_versions" ADD CONSTRAINT "platform_segment_versions_segment_id_platform_segments_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."platform_segments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_segments_audience_status_idx" ON "platform_segments" USING btree ("audience","status");