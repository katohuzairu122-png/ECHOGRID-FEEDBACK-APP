CREATE TABLE "legal_translation_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"locale" text NOT NULL,
	"section_no" integer,
	"issue" text NOT NULL,
	"suggested_text" text,
	"status" text DEFAULT 'open' NOT NULL,
	"reporter_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_by" uuid,
	"handled_at" timestamp with time zone,
	"handler_note" text,
	CONSTRAINT "ltr_status_check" CHECK ("legal_translation_reports"."status" IN ('open','accepted','rejected','resolved')),
	CONSTRAINT "ltr_issue_check" CHECK (char_length(btrim("legal_translation_reports"."issue")) BETWEEN 5 AND 1000),
	CONSTRAINT "ltr_suggested_check" CHECK ("legal_translation_reports"."suggested_text" IS NULL OR char_length(btrim("legal_translation_reports"."suggested_text")) BETWEEN 1 AND 1000),
	CONSTRAINT "ltr_section_check" CHECK ("legal_translation_reports"."section_no" IS NULL OR "legal_translation_reports"."section_no" BETWEEN 1 AND 99),
	CONSTRAINT "ltr_handled_shape" CHECK (("legal_translation_reports"."status" = 'open') = ("legal_translation_reports"."handled_at" IS NULL)),
	CONSTRAINT "ltr_note_check" CHECK ("legal_translation_reports"."handler_note" IS NULL OR char_length(btrim("legal_translation_reports"."handler_note")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "legal_translation_reports" ADD CONSTRAINT "legal_translation_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_translation_reports" ADD CONSTRAINT "legal_translation_reports_handled_by_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ltr_status_idx" ON "legal_translation_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ltr_doc_idx" ON "legal_translation_reports" USING btree ("slug","locale");