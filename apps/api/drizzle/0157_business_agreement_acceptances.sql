-- LEGAL-CENTER-01G: one new table for business acceptance of the Business Services Agreement. No existing table or row changes.
-- Not applied to any shared database; applying it needs the Owner's explicit instruction.
CREATE TABLE "business_agreement_acceptances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid,
	"accepted_by_user_id" uuid,
	"legal_document_version_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"locale" text NOT NULL,
	"content_digest" text NOT NULL,
	"source" text DEFAULT 'business_creation' NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_agreement_acceptances_source_valid" CHECK ("business_agreement_acceptances"."source" IN ('business_creation')),
	CONSTRAINT "business_agreement_acceptances_digest_valid" CHECK ("business_agreement_acceptances"."content_digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
ALTER TABLE "business_agreement_acceptances" ADD CONSTRAINT "business_agreement_acceptances_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_agreement_acceptances" ADD CONSTRAINT "business_agreement_acceptances_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_agreement_acceptances" ADD CONSTRAINT "business_agreement_acceptances_legal_document_version_id_legal_document_versions_id_fk" FOREIGN KEY ("legal_document_version_id") REFERENCES "public"."legal_document_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "business_agreement_acceptances_business_version_uq" ON "business_agreement_acceptances" USING btree ("business_id","legal_document_version_id");--> statement-breakpoint
CREATE INDEX "business_agreement_acceptances_version_idx" ON "business_agreement_acceptances" USING btree ("legal_document_version_id");