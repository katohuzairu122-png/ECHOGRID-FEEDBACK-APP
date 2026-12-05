CREATE TABLE "community_customer_blocks" (
	"blocker_id" uuid NOT NULL,
	"blocked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_blocks_blocker_id_blocked_id_pk" PRIMARY KEY("blocker_id","blocked_id"),
	CONSTRAINT "community_customer_blocks_no_self_check" CHECK ("community_customer_blocks"."blocker_id" <> "community_customer_blocks"."blocked_id")
);
--> statement-breakpoint
CREATE TABLE "community_customer_follows" (
	"follower_id" uuid NOT NULL,
	"followee_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_follows_follower_id_followee_id_pk" PRIMARY KEY("follower_id","followee_id"),
	CONSTRAINT "community_customer_follows_no_self_check" CHECK ("community_customer_follows"."follower_id" <> "community_customer_follows"."followee_id")
);
--> statement-breakpoint
CREATE TABLE "community_customer_profiles" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"bio" text,
	"avatar_key" text,
	"discoverable" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_customer_profiles_display_name_check" CHECK (char_length(btrim("community_customer_profiles"."display_name")) BETWEEN 1 AND 60),
	CONSTRAINT "community_customer_profiles_bio_check" CHECK ("community_customer_profiles"."bio" IS NULL OR char_length("community_customer_profiles"."bio") <= 160)
);
--> statement-breakpoint
ALTER TABLE "community_customer_blocks" ADD CONSTRAINT "community_customer_blocks_blocker_id_customers_id_fk" FOREIGN KEY ("blocker_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_blocks" ADD CONSTRAINT "community_customer_blocks_blocked_id_customers_id_fk" FOREIGN KEY ("blocked_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_follows" ADD CONSTRAINT "community_customer_follows_follower_id_customers_id_fk" FOREIGN KEY ("follower_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_follows" ADD CONSTRAINT "community_customer_follows_followee_id_customers_id_fk" FOREIGN KEY ("followee_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_customer_profiles" ADD CONSTRAINT "community_customer_profiles_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_customer_blocks_blocked_idx" ON "community_customer_blocks" USING btree ("blocked_id");--> statement-breakpoint
CREATE INDEX "community_customer_follows_followee_idx" ON "community_customer_follows" USING btree ("followee_id");--> statement-breakpoint
CREATE INDEX "community_customer_profiles_discoverable_idx" ON "community_customer_profiles" USING btree ("discoverable","display_name");