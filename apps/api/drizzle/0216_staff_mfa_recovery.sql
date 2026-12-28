CREATE TABLE "staff_mfa_recovery_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'pending_email' NOT NULL,
	"email_token_hash" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"approver_kind" text,
	"approver_user_id" uuid,
	"approval_reference" text,
	"approved_at" timestamp with time zone,
	"not_before" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_mfa_recovery_status_check" CHECK ("staff_mfa_recovery_requests"."status" IN ('pending_email','pending_approval','approved','completed','rejected','cancelled','expired')),
	CONSTRAINT "staff_mfa_recovery_hash_check" CHECK ("staff_mfa_recovery_requests"."email_token_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "staff_mfa_recovery_approver_check" CHECK (("staff_mfa_recovery_requests"."approver_kind" IS NULL AND "staff_mfa_recovery_requests"."approver_user_id" IS NULL AND "staff_mfa_recovery_requests"."approval_reference" IS NULL AND "staff_mfa_recovery_requests"."approved_at" IS NULL)
      OR ("staff_mfa_recovery_requests"."approver_kind" = 'platform_admin' AND "staff_mfa_recovery_requests"."approver_user_id" IS NOT NULL AND "staff_mfa_recovery_requests"."approver_user_id" <> "staff_mfa_recovery_requests"."user_id" AND char_length("staff_mfa_recovery_requests"."approval_reference") BETWEEN 8 AND 200 AND "staff_mfa_recovery_requests"."approved_at" IS NOT NULL)
      OR ("staff_mfa_recovery_requests"."approver_kind" = 'migrator_runbook' AND "staff_mfa_recovery_requests"."approver_user_id" IS NULL AND char_length("staff_mfa_recovery_requests"."approval_reference") BETWEEN 8 AND 200 AND "staff_mfa_recovery_requests"."approved_at" IS NOT NULL)),
	CONSTRAINT "staff_mfa_recovery_approved_needs_email_check" CHECK ("staff_mfa_recovery_requests"."status" NOT IN ('approved','completed') OR ("staff_mfa_recovery_requests"."email_verified_at" IS NOT NULL AND "staff_mfa_recovery_requests"."approved_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "staff_mfa_recovery_requests" ADD CONSTRAINT "staff_mfa_recovery_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_mfa_recovery_requests" ADD CONSTRAINT "staff_mfa_recovery_requests_approver_user_id_users_id_fk" FOREIGN KEY ("approver_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_mfa_recovery_one_open_uq" ON "staff_mfa_recovery_requests" USING btree ("user_id") WHERE "staff_mfa_recovery_requests"."status" IN ('pending_email','pending_approval','approved');--> statement-breakpoint
CREATE INDEX "staff_mfa_recovery_status_idx" ON "staff_mfa_recovery_requests" USING btree ("status","created_at");