CREATE TABLE "platform_announcement_recipients" (
	"announcement_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"delivered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "platform_announcement_recipients_announcement_id_business_id_pk" PRIMARY KEY("announcement_id","business_id")
);
--> statement-breakpoint
CREATE TABLE "platform_announcements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"segment_id" uuid,
	"segment_version" integer,
	"rules_snapshot" jsonb,
	"created_by" uuid NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"withdrawn_by" uuid,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_announcements_status_check" CHECK ("platform_announcements"."status" IN ('draft','published','withdrawn')),
	CONSTRAINT "platform_announcements_published_check" CHECK (("platform_announcements"."status" = 'draft') OR ("platform_announcements"."published_at" IS NOT NULL AND "platform_announcements"."published_by" IS NOT NULL)),
	CONSTRAINT "platform_announcements_withdrawn_check" CHECK (("platform_announcements"."status" = 'withdrawn') = ("platform_announcements"."withdrawn_at" IS NOT NULL)),
	CONSTRAINT "platform_announcements_segment_pin_check" CHECK (("platform_announcements"."segment_id" IS NULL AND "platform_announcements"."segment_version" IS NULL AND "platform_announcements"."rules_snapshot" IS NULL) OR "platform_announcements"."segment_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "platform_announcement_recipients" ADD CONSTRAINT "platform_announcement_recipients_announcement_id_platform_announcements_id_fk" FOREIGN KEY ("announcement_id") REFERENCES "public"."platform_announcements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_announcement_recipients" ADD CONSTRAINT "platform_announcement_recipients_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_announcements" ADD CONSTRAINT "platform_announcements_segment_id_platform_segments_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."platform_segments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_announcement_recipients_business_idx" ON "platform_announcement_recipients" USING btree ("business_id","delivered_at");--> statement-breakpoint
CREATE INDEX "platform_announcements_status_idx" ON "platform_announcements" USING btree ("status","updated_at");