CREATE TABLE "customer_guidance_progress" (
	"customer_id" uuid PRIMARY KEY NOT NULL,
	"state" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_guidance_progress_state_size" CHECK (octet_length("customer_guidance_progress"."state"::text) <= 16384),
	CONSTRAINT "customer_guidance_progress_revision_positive" CHECK ("customer_guidance_progress"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "staff_guidance_progress" (
	"user_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"state" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_guidance_progress_user_id_business_id_pk" PRIMARY KEY("user_id","business_id"),
	CONSTRAINT "staff_guidance_progress_state_size" CHECK (octet_length("staff_guidance_progress"."state"::text) <= 16384),
	CONSTRAINT "staff_guidance_progress_revision_positive" CHECK ("staff_guidance_progress"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "customer_guidance_progress" ADD CONSTRAINT "customer_guidance_progress_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_guidance_progress" ADD CONSTRAINT "staff_guidance_progress_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_guidance_progress" ADD CONSTRAINT "staff_guidance_progress_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;