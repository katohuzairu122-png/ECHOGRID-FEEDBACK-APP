-- LEGAL-CENTER-01H: one new table for manually handled privacy-rights requests. No existing table or row changes.
-- Not applied to any shared database; applying it needs the Owner's explicit instruction.
CREATE TABLE "privacy_rights_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_ref" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"state" text DEFAULT 'received' NOT NULL,
	"details" text,
	"locale" text DEFAULT 'en' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "privacy_rights_requests_kind_valid" CHECK ("privacy_rights_requests"."kind" IN ('access','correction','portability','objection','restriction')),
	CONSTRAINT "privacy_rights_requests_state_valid" CHECK ("privacy_rights_requests"."state" IN ('received','in_progress','completed','declined','cancelled')),
	CONSTRAINT "privacy_rights_requests_ref_valid" CHECK ("privacy_rights_requests"."request_ref" ~ '^PRV-[A-Z0-9]{12}$'),
	CONSTRAINT "privacy_rights_requests_details_len" CHECK ("privacy_rights_requests"."details" IS NULL OR char_length("privacy_rights_requests"."details") <= 2000),
	CONSTRAINT "privacy_rights_requests_closed_shape" CHECK (("privacy_rights_requests"."state" IN ('received','in_progress')) = ("privacy_rights_requests"."closed_at" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "privacy_rights_requests" ADD CONSTRAINT "privacy_rights_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_rights_requests_ref_uq" ON "privacy_rights_requests" USING btree ("request_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "privacy_rights_requests_one_open_uq" ON "privacy_rights_requests" USING btree ("customer_id","kind") WHERE "privacy_rights_requests"."state" IN ('received','in_progress');--> statement-breakpoint
CREATE INDEX "privacy_rights_requests_customer_idx" ON "privacy_rights_requests" USING btree ("customer_id","created_at");