CREATE TABLE "staff_mfa_action_proofs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"action" text NOT NULL,
	"digest" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_mfa_action_proofs_digest_check" CHECK ("staff_mfa_action_proofs"."digest" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "staff_totp_factors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"secret_ciphertext" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"last_used_step" bigint DEFAULT 0 NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	CONSTRAINT "staff_totp_factors_status_check" CHECK ("staff_totp_factors"."status" IN ('pending','active'))
);
--> statement-breakpoint
ALTER TABLE "staff_mfa_action_proofs" ADD CONSTRAINT "staff_mfa_action_proofs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_mfa_action_proofs" ADD CONSTRAINT "staff_mfa_action_proofs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_totp_factors" ADD CONSTRAINT "staff_totp_factors_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "staff_mfa_action_proofs_user_idx" ON "staff_mfa_action_proofs" USING btree ("user_id","business_id","action");--> statement-breakpoint
CREATE UNIQUE INDEX "staff_totp_factors_user_uq" ON "staff_totp_factors" USING btree ("user_id");