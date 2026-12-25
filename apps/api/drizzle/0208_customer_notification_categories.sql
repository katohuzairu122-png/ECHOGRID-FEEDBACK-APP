CREATE TABLE "customer_notification_categories" (
	"customer_id" uuid NOT NULL,
	"category" text NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_notification_categories_customer_id_category_pk" PRIMARY KEY("customer_id","category"),
	CONSTRAINT "customer_notification_categories_category_check" CHECK ("customer_notification_categories"."category" in ('tentaship_announcements','advertisements','business_campaigns','business_promotions','surveys','shuffle','drops','badges','reward_reminders','community_activity'))
);
--> statement-breakpoint
ALTER TABLE "customer_notification_categories" ADD CONSTRAINT "customer_notification_categories_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;