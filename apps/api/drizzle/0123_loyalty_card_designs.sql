CREATE TABLE "loyalty_card_designs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"design" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	CONSTRAINT "loyalty_card_designs_status_check" CHECK ("loyalty_card_designs"."status" IN ('draft', 'published', 'archived')),
	CONSTRAINT "loyalty_card_designs_version_check" CHECK ("loyalty_card_designs"."version" >= 1),
	CONSTRAINT "loyalty_card_designs_published_stamp" CHECK (("loyalty_card_designs"."status" = 'published') = ("loyalty_card_designs"."published_at" IS NOT NULL) OR "loyalty_card_designs"."status" = 'archived')
);
--> statement-breakpoint
ALTER TABLE "loyalty_card_designs" ADD CONSTRAINT "loyalty_card_designs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_card_designs" ADD CONSTRAINT "loyalty_card_designs_programme_business_fk" FOREIGN KEY ("program_id","business_id") REFERENCES "public"."loyalty_programs"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_card_designs_programme_version_uq" ON "loyalty_card_designs" USING btree ("program_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_card_designs_one_published_uq" ON "loyalty_card_designs" USING btree ("program_id") WHERE "loyalty_card_designs"."status" = 'published';--> statement-breakpoint
CREATE INDEX "loyalty_card_designs_business_idx" ON "loyalty_card_designs" USING btree ("business_id");
--> statement-breakpoint
CREATE FUNCTION loyalty_card_versions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'loyalty_card_designs rows are never deleted or truncated (archive instead)';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.program_id <> OLD.program_id OR NEW.version <> OLD.version OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'loyalty_card_designs ownership and version are immutable';
  END IF;
  IF OLD.status <> 'draft' AND NEW.design IS DISTINCT FROM OLD.design THEN
    RAISE EXCEPTION 'a published or archived card design never changes';
  END IF;
  IF OLD.status = 'archived' AND NEW.status <> 'archived' THEN
    RAISE EXCEPTION 'an archived card design cannot be revived';
  END IF;
  IF OLD.status = 'published' AND NEW.status = 'draft' THEN
    RAISE EXCEPTION 'a published card design cannot return to draft';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER loyalty_card_versions_guard_trg BEFORE UPDATE OR DELETE ON loyalty_card_designs FOR EACH ROW EXECUTE FUNCTION loyalty_card_versions_guard();
--> statement-breakpoint
ALTER TABLE loyalty_card_designs ENABLE ALWAYS TRIGGER loyalty_card_versions_guard_trg;
--> statement-breakpoint
CREATE TRIGGER loyalty_card_versions_no_truncate BEFORE TRUNCATE ON loyalty_card_designs FOR EACH STATEMENT EXECUTE FUNCTION loyalty_card_versions_guard();
--> statement-breakpoint
ALTER TABLE loyalty_card_designs ENABLE ALWAYS TRIGGER loyalty_card_versions_no_truncate;
