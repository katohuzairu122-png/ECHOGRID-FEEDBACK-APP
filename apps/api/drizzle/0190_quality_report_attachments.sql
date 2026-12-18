CREATE TABLE "quality_attachment_tombstones" (
	"object_key" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quality_report_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"scan_status" text DEFAULT 'PENDING' NOT NULL,
	"scanned_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qra_type_valid" CHECK ("quality_report_attachments"."content_type" IN ('image/png','image/jpeg')),
	CONSTRAINT "qra_size_valid" CHECK ("quality_report_attachments"."size_bytes" BETWEEN 1 AND 2097152),
	CONSTRAINT "qra_sha_shape" CHECK ("quality_report_attachments"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "qra_scan_valid" CHECK ("quality_report_attachments"."scan_status" IN ('PENDING','CLEAN','INFECTED','SCAN_UNAVAILABLE'))
);
--> statement-breakpoint
ALTER TABLE "quality_report_attachments" ADD CONSTRAINT "quality_report_attachments_report_id_quality_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."quality_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "qra_key_uq" ON "quality_report_attachments" USING btree ("object_key");--> statement-breakpoint
CREATE INDEX "qra_report_idx" ON "quality_report_attachments" USING btree ("report_id","created_at");
--> statement-breakpoint
CREATE FUNCTION quality_attachment_tombstone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO quality_attachment_tombstones (object_key) VALUES (OLD.object_key) ON CONFLICT DO NOTHING;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER quality_attachment_tombstone_trg BEFORE DELETE ON quality_report_attachments FOR EACH ROW EXECUTE FUNCTION quality_attachment_tombstone();
--> statement-breakpoint
CREATE FUNCTION quality_attachment_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.report_id <> OLD.report_id OR NEW.object_key <> OLD.object_key OR NEW.content_type <> OLD.content_type
     OR NEW.size_bytes <> OLD.size_bytes OR NEW.sha256 <> OLD.sha256 OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'quality attachment content is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER quality_attachment_frozen_trg BEFORE UPDATE ON quality_report_attachments FOR EACH ROW EXECUTE FUNCTION quality_attachment_frozen();
