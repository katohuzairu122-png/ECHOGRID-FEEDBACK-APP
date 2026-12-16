CREATE TABLE "discovery_business_participation" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"disclosure_version" text NOT NULL,
	"consented_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consented_by" uuid,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_business_participation_status" CHECK ("discovery_business_participation"."status" IN ('participating','withdrawn')),
	CONSTRAINT "discovery_business_participation_withdrawn_fields" CHECK (("discovery_business_participation"."status" = 'withdrawn') = ("discovery_business_participation"."withdrawn_at" IS NOT NULL)),
	CONSTRAINT "discovery_business_participation_disclosure_format" CHECK ("discovery_business_participation"."disclosure_version" ~ '^[a-z0-9._-]{3,64}$')
);
--> statement-breakpoint
CREATE TABLE "discovery_customer_interests" (
	"customer_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_customer_interests_customer_id_category_id_pk" PRIMARY KEY("customer_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "discovery_customer_preferences" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"country_code" text,
	"city" text,
	"region" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discovery_customer_preferences_country_format" CHECK ("discovery_customer_preferences"."country_code" IS NULL OR "discovery_customer_preferences"."country_code" ~ '^[A-Z]{2}$'),
	CONSTRAINT "discovery_customer_preferences_city_needs_country" CHECK ("discovery_customer_preferences"."city" IS NULL OR "discovery_customer_preferences"."country_code" IS NOT NULL),
	CONSTRAINT "discovery_customer_preferences_region_needs_country" CHECK ("discovery_customer_preferences"."region" IS NULL OR "discovery_customer_preferences"."country_code" IS NOT NULL),
	CONSTRAINT "discovery_customer_preferences_text_length" CHECK (("discovery_customer_preferences"."city" IS NULL OR char_length("discovery_customer_preferences"."city") BETWEEN 1 AND 80) AND ("discovery_customer_preferences"."region" IS NULL OR char_length("discovery_customer_preferences"."region") BETWEEN 1 AND 80))
);
--> statement-breakpoint
CREATE TABLE "discovery_exposures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"mode" text NOT NULL,
	"position" integer NOT NULL,
	"shown_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_at" timestamp with time zone,
	CONSTRAINT "discovery_exposures_mode" CHECK ("discovery_exposures"."mode" IN ('business','local','interest','network','b2b')),
	CONSTRAINT "discovery_exposures_position" CHECK ("discovery_exposures"."position" BETWEEN 0 AND 99)
);
--> statement-breakpoint
ALTER TABLE "discovery_business_participation" ADD CONSTRAINT "discovery_business_participation_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_business_participation" ADD CONSTRAINT "discovery_business_participation_consented_by_users_id_fk" FOREIGN KEY ("consented_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_business_participation" ADD CONSTRAINT "discovery_business_participation_withdrawn_by_users_id_fk" FOREIGN KEY ("withdrawn_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_customer_interests" ADD CONSTRAINT "discovery_customer_interests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_customer_interests" ADD CONSTRAINT "discovery_customer_interests_category_id_business_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."business_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_customer_preferences" ADD CONSTRAINT "discovery_customer_preferences_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_exposures" ADD CONSTRAINT "discovery_exposures_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discovery_exposures" ADD CONSTRAINT "discovery_exposures_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discovery_business_participation_status_idx" ON "discovery_business_participation" USING btree ("status");--> statement-breakpoint
CREATE INDEX "discovery_customer_interests_category_idx" ON "discovery_customer_interests" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "discovery_exposures_customer_shown_idx" ON "discovery_exposures" USING btree ("customer_id","shown_at");--> statement-breakpoint
CREATE INDEX "discovery_exposures_business_shown_idx" ON "discovery_exposures" USING btree ("business_id","shown_at");