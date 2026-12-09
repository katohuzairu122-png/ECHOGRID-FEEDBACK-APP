ALTER TABLE "business_assets" DROP CONSTRAINT "business_assets_kind_check";--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD COLUMN "image_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "network_post_revisions" ADD CONSTRAINT "network_post_revisions_image_asset_id_business_assets_id_fk" FOREIGN KEY ("image_asset_id") REFERENCES "public"."business_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_assets" ADD CONSTRAINT "business_assets_kind_check" CHECK ("business_assets"."kind" IN ('card_logo', 'card_stamp', 'card_background', 'profile_logo', 'profile_cover', 'reward_image', 'illustration', 'post_image'));

--> statement-breakpoint
-- A post image is part of the reviewed content: once a revision is submitted its image (like its text and link) can never change.
CREATE OR REPLACE FUNCTION network_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'network revisions are never deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft', 'submitted') THEN
      RAISE EXCEPTION 'a draft revision can only be submitted' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  ELSE
    IF NEW.post_id IS DISTINCT FROM OLD.post_id OR NEW.revision_no IS DISTINCT FROM OLD.revision_no
       OR NEW.body IS DISTINCT FROM OLD.body OR NEW.link_url IS DISTINCT FROM OLD.link_url
       OR NEW.image_asset_id IS DISTINCT FROM OLD.image_asset_id
       OR NEW.content_locale IS DISTINCT FROM OLD.content_locale OR NEW.content_digest IS DISTINCT FROM OLD.content_digest
       OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'a submitted network revision is immutable' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NOT ((OLD.status = 'submitted' AND NEW.status IN ('submitted', 'approved', 'rejected'))
         OR (OLD.status = 'approved' AND NEW.status IN ('approved', 'superseded'))
         OR (OLD.status = NEW.status)) THEN
      RAISE EXCEPTION 'illegal network revision transition % -> %', OLD.status, NEW.status
        USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD.status IN ('rejected', 'superseded') AND ROW(NEW.*) IS DISTINCT FROM ROW(OLD.*) THEN
      RAISE EXCEPTION 'a % network revision is final', OLD.status USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
