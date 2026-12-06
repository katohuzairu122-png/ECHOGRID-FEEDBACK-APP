CREATE TABLE "b2b_commercial_contacts" (
	"business_id" uuid PRIMARY KEY NOT NULL,
	"telephone" text,
	"email" text,
	"whatsapp" text,
	"website" text,
	"address" text,
	"version" integer DEFAULT 1 NOT NULL,
	"published_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "b2b_commercial_contacts_telephone_check" CHECK ("b2b_commercial_contacts"."telephone" IS NULL OR "b2b_commercial_contacts"."telephone" ~ '^[+][1-9][0-9]{6,14}$'),
	CONSTRAINT "b2b_commercial_contacts_whatsapp_check" CHECK ("b2b_commercial_contacts"."whatsapp" IS NULL OR "b2b_commercial_contacts"."whatsapp" ~ '^[+][1-9][0-9]{6,14}$'),
	CONSTRAINT "b2b_commercial_contacts_email_length" CHECK ("b2b_commercial_contacts"."email" IS NULL OR char_length("b2b_commercial_contacts"."email") BETWEEN 3 AND 254),
	CONSTRAINT "b2b_commercial_contacts_website_check" CHECK ("b2b_commercial_contacts"."website" IS NULL OR (char_length("b2b_commercial_contacts"."website") <= 1000 AND "b2b_commercial_contacts"."website" LIKE 'https://%')),
	CONSTRAINT "b2b_commercial_contacts_address_check" CHECK ("b2b_commercial_contacts"."address" IS NULL OR char_length(btrim("b2b_commercial_contacts"."address")) BETWEEN 1 AND 250),
	CONSTRAINT "b2b_commercial_contacts_version_check" CHECK ("b2b_commercial_contacts"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "b2b_commercial_contacts" ADD CONSTRAINT "b2b_commercial_contacts_business_id_b2b_commercial_profiles_business_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."b2b_commercial_profiles"("business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "b2b_commercial_contacts" ADD CONSTRAINT "b2b_commercial_contacts_published_by_users_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;