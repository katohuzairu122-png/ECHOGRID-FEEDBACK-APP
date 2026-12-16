CREATE TABLE "quality_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_customer_id" uuid,
	"reporter_user_id" uuid,
	"reporter_role" text NOT NULL,
	"category" text NOT NULL,
	"status" text DEFAULT 'SUBMITTED' NOT NULL,
	"description" text NOT NULL,
	"route" text NOT NULL,
	"locale" text NOT NULL,
	"app_version" text,
	"catalogue_revision" text,
	"translation_key" text,
	"device_category" text DEFAULT 'unknown' NOT NULL,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "quality_reports_one_reporter" CHECK (("quality_reports"."reporter_customer_id" IS NOT NULL)::int + ("quality_reports"."reporter_user_id" IS NOT NULL)::int = 1),
	CONSTRAINT "quality_reports_role_matches" CHECK (("quality_reports"."reporter_role" = 'customer') = ("quality_reports"."reporter_customer_id" IS NOT NULL)),
	CONSTRAINT "quality_reports_role_valid" CHECK ("quality_reports"."reporter_role" IN ('customer','business_staff','cashier','platform_staff')),
	CONSTRAINT "quality_reports_category_valid" CHECK ("quality_reports"."category" IN ('SPELLING_ERROR','WRONG_TRANSLATION','UNCLEAR_WORDING','DISPLAY_PROBLEM','FEATURE_NOT_WORKING','SLOW_OR_ERROR','ACCESSIBILITY_PROBLEM','SECURITY_VULNERABILITY','SUGGESTION','OTHER') AND "quality_reports"."category" <> 'SECURITY_VULNERABILITY'),
	CONSTRAINT "quality_reports_status_valid" CHECK ("quality_reports"."status" IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','RESOLVED','VERIFIED','CLOSED','DUPLICATE','REJECTED','REOPENED')),
	CONSTRAINT "quality_reports_description_length" CHECK (char_length("quality_reports"."description") BETWEEN 5 AND 2000),
	CONSTRAINT "quality_reports_route_shape" CHECK ("quality_reports"."route" ~ '^/[a-z0-9:._/-]{0,199}$'),
	CONSTRAINT "quality_reports_device_valid" CHECK ("quality_reports"."device_category" IN ('phone','tablet','desktop','installed_app','unknown')),
	CONSTRAINT "quality_reports_revision_shape" CHECK ("quality_reports"."catalogue_revision" IS NULL OR "quality_reports"."catalogue_revision" ~ '^sha256:[0-9a-f]{64}$'),
	CONSTRAINT "quality_reports_dedupe_shape" CHECK ("quality_reports"."dedupe_key" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "quality_reports_expiry" CHECK ("quality_reports"."expires_at" > "quality_reports"."created_at")
);
--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_reporter_customer_id_customers_id_fk" FOREIGN KEY ("reporter_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_reports" ADD CONSTRAINT "quality_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quality_reports_open_customer_uq" ON "quality_reports" USING btree ("reporter_customer_id","dedupe_key") WHERE "quality_reports"."reporter_customer_id" IS NOT NULL AND "quality_reports"."status" IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED');--> statement-breakpoint
CREATE UNIQUE INDEX "quality_reports_open_user_uq" ON "quality_reports" USING btree ("reporter_user_id","dedupe_key") WHERE "quality_reports"."reporter_user_id" IS NOT NULL AND "quality_reports"."status" IN ('SUBMITTED','TRIAGED','UNDER_REVIEW','IN_PROGRESS','REOPENED');--> statement-breakpoint
CREATE INDEX "quality_reports_queue_idx" ON "quality_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "quality_reports_customer_idx" ON "quality_reports" USING btree ("reporter_customer_id","created_at");--> statement-breakpoint
CREATE INDEX "quality_reports_user_idx" ON "quality_reports" USING btree ("reporter_user_id","created_at");--> statement-breakpoint
CREATE INDEX "quality_reports_expiry_idx" ON "quality_reports" USING btree ("expires_at");