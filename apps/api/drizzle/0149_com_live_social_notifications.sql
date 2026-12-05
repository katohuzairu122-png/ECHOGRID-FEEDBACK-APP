CREATE TABLE "community_notification_preferences" (
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_notification_preferences_customer_id_kind_pk" PRIMARY KEY("customer_id","kind"),
	CONSTRAINT "community_notification_preferences_kind_check" CHECK ("community_notification_preferences"."kind" in ('new_follower','post_like','post_comment','comment_reply','review_response'))
);
--> statement-breakpoint
CREATE TABLE "community_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_id" uuid NOT NULL,
	"actor_id" uuid,
	"kind" text NOT NULL,
	"subject_kind" text,
	"subject_handle" text,
	"outcome" text,
	"dedupe_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "community_notifications_kind_check" CHECK ("community_notifications"."kind" in ('new_follower','post_like','post_comment','comment_reply','review_response','moderation_outcome')),
	CONSTRAINT "community_notifications_subject_kind_check" CHECK ("community_notifications"."subject_kind" is null or "community_notifications"."subject_kind" in ('post','comment','review','media')),
	CONSTRAINT "community_notifications_no_self_check" CHECK ("community_notifications"."actor_id" is null or "community_notifications"."actor_id" <> "community_notifications"."recipient_id"),
	CONSTRAINT "community_notifications_outcome_check" CHECK (("community_notifications"."kind" = 'moderation_outcome' and "community_notifications"."outcome" in ('approved','rejected','removed') and "community_notifications"."actor_id" is null) or ("community_notifications"."kind" <> 'moderation_outcome' and "community_notifications"."outcome" is null))
);
--> statement-breakpoint
ALTER TABLE "community_notification_preferences" ADD CONSTRAINT "community_notification_preferences_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_notifications" ADD CONSTRAINT "community_notifications_recipient_id_customers_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_notifications" ADD CONSTRAINT "community_notifications_actor_id_customers_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_notifications_recipient_dedupe_key" ON "community_notifications" USING btree ("recipient_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "community_notifications_recipient_created_idx" ON "community_notifications" USING btree ("recipient_id","created_at","id");