-- MASTER-05: screenshot rows carry a row-level write guard, so the table also denies TRUNCATE (same pattern as quality_report_events, 0180).
CREATE OR REPLACE FUNCTION quality_attachment_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'QUALITY_ATTACHMENT_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER quality_attachment_no_truncate BEFORE TRUNCATE ON quality_report_attachments
  FOR EACH STATEMENT EXECUTE FUNCTION quality_attachment_truncate_denied();
--> statement-breakpoint
ALTER TABLE quality_report_attachments ENABLE ALWAYS TRIGGER quality_attachment_no_truncate;
