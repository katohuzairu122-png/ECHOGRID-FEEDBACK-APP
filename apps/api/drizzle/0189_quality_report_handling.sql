CREATE TABLE "quality_report_handling" (
	"report_id" uuid PRIMARY KEY NOT NULL,
	"priority" text DEFAULT 'NORMAL' NOT NULL,
	"assignee_user_id" uuid,
	"escalated_at" timestamp with time zone,
	"retention_class" text DEFAULT 'STANDARD' NOT NULL,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qrh_priority_valid" CHECK ("quality_report_handling"."priority" IN ('LOW','NORMAL','HIGH','URGENT')),
	CONSTRAINT "qrh_class_valid" CHECK ("quality_report_handling"."retention_class" IN ('STANDARD','EXTENDED','EVIDENCE'))
);
--> statement-breakpoint
ALTER TABLE "quality_report_handling" ADD CONSTRAINT "quality_report_handling_report_id_quality_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."quality_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quality_report_handling" ADD CONSTRAINT "quality_report_handling_assignee_user_id_users_id_fk" FOREIGN KEY ("assignee_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qrh_assignee_idx" ON "quality_report_handling" USING btree ("assignee_user_id");