CREATE TABLE "community_customer_post_likes" (
	"customer_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_post_likes_customer_id_post_id_pk" PRIMARY KEY("customer_id","post_id")
);
--> statement-breakpoint
ALTER TABLE "community_customer_post_likes" ADD CONSTRAINT "community_customer_post_likes_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_post_likes" ADD CONSTRAINT "community_customer_post_likes_post_id_community_customer_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_customer_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_customer_post_likes_post_idx" ON "community_customer_post_likes" USING btree ("post_id");