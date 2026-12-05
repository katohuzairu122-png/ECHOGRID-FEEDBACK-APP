CREATE TABLE "community_content_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_customer_id" uuid NOT NULL,
	"post_id" uuid,
	"comment_id" uuid,
	"reason_code" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'open' NOT NULL,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolution" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_reports_one_subject" CHECK (("community_content_reports"."post_id" IS NOT NULL) <> ("community_content_reports"."comment_id" IS NOT NULL)),
	CONSTRAINT "community_reports_reason_valid" CHECK ("community_content_reports"."reason_code" IN ('hate_or_harassment','threats','sexual_content','illegal_goods_services','fraud_or_scam','impersonation','personal_data','misleading_claim','competitor_disparagement','unsafe_link','spam_or_duplicate')),
	CONSTRAINT "community_reports_status_valid" CHECK ("community_content_reports"."status" IN ('open','actioned','dismissed')),
	CONSTRAINT "community_reports_note_length" CHECK ("community_content_reports"."note" IS NULL OR char_length("community_content_reports"."note") <= 300),
	CONSTRAINT "community_reports_resolution_valid" CHECK ("community_content_reports"."resolution" IS NULL OR "community_content_reports"."resolution" IN ('removed','no_action')),
	CONSTRAINT "community_reports_resolved_evidence" CHECK (("community_content_reports"."status" = 'open') = ("community_content_reports"."resolved_at" IS NULL AND "community_content_reports"."resolved_by" IS NULL AND "community_content_reports"."resolution" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_content_reports_reporter_customer_id_customers_id_fk" FOREIGN KEY ("reporter_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_content_reports_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_content_reports_comment_id_community_customer_post_comments_id_fk" FOREIGN KEY ("comment_id") REFERENCES "public"."community_customer_post_comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_content_reports" ADD CONSTRAINT "community_content_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_reports_open_post_uq" ON "community_content_reports" USING btree ("reporter_customer_id","post_id") WHERE "community_content_reports"."status" = 'open' AND "community_content_reports"."post_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "community_reports_open_comment_uq" ON "community_content_reports" USING btree ("reporter_customer_id","comment_id") WHERE "community_content_reports"."status" = 'open' AND "community_content_reports"."comment_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "community_reports_queue_idx" ON "community_content_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "community_reports_post_idx" ON "community_content_reports" USING btree ("post_id");--> statement-breakpoint
CREATE INDEX "community_reports_comment_idx" ON "community_content_reports" USING btree ("comment_id");