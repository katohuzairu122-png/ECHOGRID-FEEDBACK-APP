CREATE TABLE "business_profile_revision_presentation" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"business_id" uuid NOT NULL,
	"logo_asset_id" uuid,
	"cover_asset_id" uuid,
	"hours" jsonb,
	"social" jsonb,
	"contact_email" text,
	"contact_phone" text,
	"publish_programme" boolean DEFAULT false NOT NULL,
	CONSTRAINT "business_profile_revision_presentation_email" CHECK ("business_profile_revision_presentation"."contact_email" IS NULL OR (char_length("business_profile_revision_presentation"."contact_email") <= 254 AND "business_profile_revision_presentation"."contact_email" ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+[.][^[:space:]@<>"]{2,24}$')),
	CONSTRAINT "business_profile_revision_presentation_phone" CHECK ("business_profile_revision_presentation"."contact_phone" IS NULL OR "business_profile_revision_presentation"."contact_phone" ~ '^[+][1-9][0-9]{6,14}$'),
	CONSTRAINT "business_profile_revision_presentation_hours_array" CHECK ("business_profile_revision_presentation"."hours" IS NULL OR jsonb_typeof("business_profile_revision_presentation"."hours") = 'array'),
	CONSTRAINT "business_profile_revision_presentation_social_array" CHECK ("business_profile_revision_presentation"."social" IS NULL OR (jsonb_typeof("business_profile_revision_presentation"."social") = 'array' AND jsonb_array_length("business_profile_revision_presentation"."social") <= 6))
);
--> statement-breakpoint
ALTER TABLE "business_assets" DROP CONSTRAINT "business_assets_kind_check";--> statement-breakpoint
ALTER TABLE "business_profile_revision_presentation" ADD CONSTRAINT "business_profile_revision_presentation_logo_asset_id_business_assets_id_fk" FOREIGN KEY ("logo_asset_id") REFERENCES "public"."business_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_profile_revision_presentation" ADD CONSTRAINT "business_profile_revision_presentation_cover_asset_id_business_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."business_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_profile_revision_presentation" ADD CONSTRAINT "business_profile_revision_presentation_revision_business_fk" FOREIGN KEY ("revision_id","business_id") REFERENCES "public"."business_profile_revisions"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_assets" ADD CONSTRAINT "business_assets_kind_check" CHECK ("business_assets"."kind" IN ('card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover'));--> statement-breakpoint
-- Presentation fields are content of a revision: writable only while it is a draft (same guard as translations and locations); never truncated.
CREATE TRIGGER business_profile_presentation_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON business_profile_revision_presentation
  FOR EACH ROW EXECUTE FUNCTION business_profile_child_guard();
--> statement-breakpoint
CREATE TRIGGER business_profile_revision_presentation_no_truncate BEFORE TRUNCATE ON business_profile_revision_presentation FOR EACH STATEMENT EXECUTE FUNCTION business_profile_truncate_denied();
--> statement-breakpoint
-- Same hardening as the sibling profile tables (0080): both guards also fire under session_replication_role = replica.
ALTER TABLE business_profile_revision_presentation ENABLE ALWAYS TRIGGER business_profile_presentation_guard_trg;
--> statement-breakpoint
ALTER TABLE business_profile_revision_presentation ENABLE ALWAYS TRIGGER business_profile_revision_presentation_no_truncate;
