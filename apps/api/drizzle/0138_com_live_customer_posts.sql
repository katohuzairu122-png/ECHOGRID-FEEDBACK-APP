CREATE TABLE "community_customer_post_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"body" text NOT NULL,
	"content_locale" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_rev_no_positive" CHECK ("community_customer_post_revisions"."revision_no" >= 1),
	CONSTRAINT "community_customer_rev_body_length" CHECK (char_length(btrim("community_customer_post_revisions"."body")) BETWEEN 1 AND 1000),
	CONSTRAINT "community_customer_rev_body_plain_text" CHECK ("community_customer_post_revisions"."body" !~ '[<>]' AND "community_customer_post_revisions"."body" !~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]'),
	CONSTRAINT "community_customer_rev_locale" CHECK ("community_customer_post_revisions"."content_locale" IN ('en','fr','es','ar')),
	CONSTRAINT "community_customer_rev_status_valid" CHECK ("community_customer_post_revisions"."status" IN ('pending','approved','rejected','superseded')),
	CONSTRAINT "community_customer_rev_decision_evidence" CHECK ("community_customer_post_revisions"."status" NOT IN ('approved','rejected') OR ("community_customer_post_revisions"."decided_at" IS NOT NULL AND "community_customer_post_revisions"."decided_by" IS NOT NULL)),
	CONSTRAINT "community_customer_rev_rejection_reason" CHECK (("community_customer_post_revisions"."status" = 'rejected') = ("community_customer_post_revisions"."reason_code" IS NOT NULL)),
	CONSTRAINT "community_customer_rev_reason_valid" CHECK ("community_customer_post_revisions"."reason_code" IS NULL OR "community_customer_post_revisions"."reason_code" IN ('hate_or_harassment','threats','sexual_content','illegal_goods_services','fraud_or_scam','impersonation','personal_data','misleading_claim','competitor_disparagement','unsafe_link','spam_or_duplicate'))
);
--> statement-breakpoint
CREATE TABLE "community_customer_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"handle" text NOT NULL,
	"author_customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"business_id" uuid,
	"state" text DEFAULT 'pending' NOT NULL,
	"live_revision_id" uuid,
	"published_at" timestamp with time zone,
	"state_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_posts_handle_format" CHECK ("community_customer_posts"."handle" ~ '^[A-Za-z0-9_-]{22}$'),
	CONSTRAINT "community_customer_posts_kind_valid" CHECK ("community_customer_posts"."kind" IN ('status','purchase_experience','recommendation','loyalty_journey')),
	CONSTRAINT "community_customer_posts_state_valid" CHECK ("community_customer_posts"."state" IN ('pending','published','rejected','removed','withdrawn')),
	CONSTRAINT "community_customer_posts_published_evidence" CHECK ("community_customer_posts"."state" <> 'published' OR ("community_customer_posts"."live_revision_id" IS NOT NULL AND "community_customer_posts"."published_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_post_revisions_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_post_revisions" ADD CONSTRAINT "community_customer_post_revisions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_posts" ADD CONSTRAINT "community_customer_posts_author_customer_id_customers_id_fk" FOREIGN KEY ("author_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_posts" ADD CONSTRAINT "community_customer_posts_business_id_business_public_profiles_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business_public_profiles"("business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_post_revisions_no_uq" ON "community_customer_post_revisions" USING btree ("post_id","revision_no");--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_post_revisions_one_pending_uq" ON "community_customer_post_revisions" USING btree ("post_id") WHERE "community_customer_post_revisions"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "community_customer_post_revisions_queue_idx" ON "community_customer_post_revisions" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_posts_handle_uq" ON "community_customer_posts" USING btree ("handle");--> statement-breakpoint
CREATE INDEX "community_customer_posts_feed_idx" ON "community_customer_posts" USING btree ("state","published_at","id");--> statement-breakpoint
CREATE INDEX "community_customer_posts_author_idx" ON "community_customer_posts" USING btree ("author_customer_id","state","created_at");