CREATE TABLE "customer_reward_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"business_name" text NOT NULL,
	"reward_name" text,
	"points" integer,
	"occurred_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "customer_reward_notifications_kind_check" CHECK ("customer_reward_notifications"."kind" in ('points_received','stamp_received','reward_received','reward_redeemed')),
	CONSTRAINT "customer_reward_notifications_points_check" CHECK ("customer_reward_notifications"."points" is null or "customer_reward_notifications"."points" > 0)
);
--> statement-breakpoint
ALTER TABLE "customer_reward_notifications" ADD CONSTRAINT "customer_reward_notifications_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_reward_notifications" ADD CONSTRAINT "customer_reward_notifications_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_reward_notifications_customer_dedupe_key" ON "customer_reward_notifications" USING btree ("customer_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "customer_reward_notifications_customer_occurred_idx" ON "customer_reward_notifications" USING btree ("customer_id","occurred_at","id");