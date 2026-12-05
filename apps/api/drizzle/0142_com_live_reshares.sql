CREATE TABLE "community_customer_reshares" (
	"id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"sharer_customer_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_reshares_sharer_customer_id_post_id_pk" PRIMARY KEY("sharer_customer_id","post_id")
);
--> statement-breakpoint
ALTER TABLE "community_customer_reshares" ADD CONSTRAINT "community_customer_reshares_sharer_customer_id_customers_id_fk" FOREIGN KEY ("sharer_customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_reshares" ADD CONSTRAINT "community_customer_reshares_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_customer_reshares_id_uq" ON "community_customer_reshares" USING btree ("id");--> statement-breakpoint
CREATE INDEX "community_customer_reshares_feed_idx" ON "community_customer_reshares" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "community_customer_reshares_post_idx" ON "community_customer_reshares" USING btree ("post_id");