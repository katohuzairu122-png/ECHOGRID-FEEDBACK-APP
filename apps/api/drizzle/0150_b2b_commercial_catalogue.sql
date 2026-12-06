CREATE TABLE "b2b_commercial_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"unit" text,
	"availability" text NOT NULL,
	"coverage" text,
	"image_asset_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "b2b_commercial_listings_kind_check" CHECK ("b2b_commercial_listings"."kind" IN ('product_sold','service_offered','raw_material_supplied','finished_good_supplied','material_required','product_required','procurement_opportunity','wholesale_service','distribution_service')),
	CONSTRAINT "b2b_commercial_listings_status_check" CHECK ("b2b_commercial_listings"."status" IN ('draft','pending','published','rejected','withdrawn','archived')),
	CONSTRAINT "b2b_commercial_listings_availability_check" CHECK ("b2b_commercial_listings"."availability" IN ('available','limited','on_request','unavailable')),
	CONSTRAINT "b2b_commercial_listings_name_check" CHECK (char_length(btrim("b2b_commercial_listings"."name")) BETWEEN 1 AND 120),
	CONSTRAINT "b2b_commercial_listings_description_check" CHECK (char_length(btrim("b2b_commercial_listings"."description")) BETWEEN 1 AND 2000),
	CONSTRAINT "b2b_commercial_listings_unit_check" CHECK ("b2b_commercial_listings"."unit" IS NULL OR char_length(btrim("b2b_commercial_listings"."unit")) BETWEEN 1 AND 60),
	CONSTRAINT "b2b_commercial_listings_coverage_check" CHECK ("b2b_commercial_listings"."coverage" IS NULL OR char_length(btrim("b2b_commercial_listings"."coverage")) BETWEEN 1 AND 160),
	CONSTRAINT "b2b_commercial_listings_version_check" CHECK ("b2b_commercial_listings"."version" > 0),
	CONSTRAINT "b2b_commercial_listings_publication_check" CHECK (("b2b_commercial_listings"."status" = 'published') = ("b2b_commercial_listings"."published_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "b2b_commercial_profiles" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"discoverable" boolean DEFAULT false NOT NULL,
	"classifications" text[] DEFAULT '{}'::text[] NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_commercial_profiles_classifications_check" CHECK ("b2b_commercial_profiles"."classifications" <@ ARRAY['supplier','buyer','manufacturer','distributor','service_provider']::text[] AND cardinality("b2b_commercial_profiles"."classifications") <= 5),
	CONSTRAINT "b2b_commercial_profiles_version_check" CHECK ("b2b_commercial_profiles"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "b2b_commercial_listings" ADD CONSTRAINT "b2b_commercial_listings_business_id_b2b_commercial_profiles_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."b2b_commercial_profiles"("business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_listings" ADD CONSTRAINT "b2b_commercial_listings_image_asset_id_business_assets_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."business_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_listings" ADD CONSTRAINT "b2b_commercial_listings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_profiles" ADD CONSTRAINT "b2b_commercial_profiles_business_id_business_public_profiles_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."business_public_profiles"("business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_profiles" ADD CONSTRAINT "b2b_commercial_profiles_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "b2b_commercial_listings_business_state_idx" ON "b2b_commercial_listings" USING btree ("business_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "b2b_commercial_listings_published_kind_idx" ON "b2b_commercial_listings" USING btree ("kind","published_at","id") WHERE "b2b_commercial_listings"."status" = 'published';