CREATE TABLE "identity_merge_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"survivor_customer_id" uuid NOT NULL,
	"retired_customer_id" uuid NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"reason" text NOT NULL,
	"plan_digest" text NOT NULL,
	"plan" jsonb NOT NULL,
	"proposed_by_user_id" uuid NOT NULL,
	"survivor_proof_challenge_id" uuid,
	"retired_proof_challenge_id" uuid,
	"mfa_verified_at" timestamp with time zone,
	"mfa_verified_by_user_id" uuid,
	"approved_by_user_id" uuid,
	"approved_at" timestamp with time zone,
	"executed_by_user_id" uuid,
	"executed_at" timestamp with time zone,
	"rollback_snapshot" jsonb,
	"rollback_expires_at" timestamp with time zone,
	"rolled_back_by_user_id" uuid,
	"rolled_back_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "identity_merge_cases_distinct" CHECK ("identity_merge_cases"."survivor_customer_id" <> "identity_merge_cases"."retired_customer_id"),
	CONSTRAINT "identity_merge_cases_status_valid" CHECK ("identity_merge_cases"."status" IN ('proposed','approved','executed','rolled_back','cancelled')),
	CONSTRAINT "identity_merge_cases_reason_length" CHECK (char_length("identity_merge_cases"."reason") BETWEEN 10 AND 500),
	CONSTRAINT "identity_merge_cases_digest" CHECK ("identity_merge_cases"."plan_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "identity_merge_cases_approver_differs" CHECK ("identity_merge_cases"."approved_by_user_id" IS NULL OR "identity_merge_cases"."approved_by_user_id" <> "identity_merge_cases"."proposed_by_user_id"),
	CONSTRAINT "identity_merge_cases_approval_shape" CHECK (("identity_merge_cases"."approved_by_user_id" IS NULL) = ("identity_merge_cases"."approved_at" IS NULL)),
	CONSTRAINT "identity_merge_cases_mfa_shape" CHECK (("identity_merge_cases"."mfa_verified_at" IS NULL) = ("identity_merge_cases"."mfa_verified_by_user_id" IS NULL)),
	CONSTRAINT "identity_merge_cases_executed_evidence" CHECK ("identity_merge_cases"."status" NOT IN ('executed','rolled_back') OR ("identity_merge_cases"."approved_at" IS NOT NULL AND "identity_merge_cases"."mfa_verified_at" IS NOT NULL AND "identity_merge_cases"."survivor_proof_challenge_id" IS NOT NULL AND "identity_merge_cases"."retired_proof_challenge_id" IS NOT NULL AND "identity_merge_cases"."executed_at" IS NOT NULL AND "identity_merge_cases"."rollback_snapshot" IS NOT NULL AND "identity_merge_cases"."rollback_expires_at" IS NOT NULL)),
	CONSTRAINT "identity_merge_cases_rollback_shape" CHECK (("identity_merge_cases"."status" = 'rolled_back') = ("identity_merge_cases"."rolled_back_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_survivor_customer_id_customers_id_fk" FOREIGN KEY ("survivor_customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_retired_customer_id_customers_id_fk" FOREIGN KEY ("retired_customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_proposed_by_user_id_users_id_fk" FOREIGN KEY ("proposed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_survivor_proof_challenge_id_customer_auth_challenges_id_fk" FOREIGN KEY ("survivor_proof_challenge_id") REFERENCES "public"."customer_auth_challenges"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_retired_proof_challenge_id_customer_auth_challenges_id_fk" FOREIGN KEY ("retired_proof_challenge_id") REFERENCES "public"."customer_auth_challenges"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_mfa_verified_by_user_id_users_id_fk" FOREIGN KEY ("mfa_verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_approved_by_user_id_users_id_fk" FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_executed_by_user_id_users_id_fk" FOREIGN KEY ("executed_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_merge_cases" ADD CONSTRAINT "identity_merge_cases_rolled_back_by_user_id_users_id_fk" FOREIGN KEY ("rolled_back_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "identity_merge_cases_survivor_idx" ON "identity_merge_cases" USING btree ("survivor_customer_id");--> statement-breakpoint
CREATE INDEX "identity_merge_cases_retired_idx" ON "identity_merge_cases" USING btree ("retired_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "identity_merge_cases_open_retired_uq" ON "identity_merge_cases" USING btree ("retired_customer_id") WHERE "identity_merge_cases"."status" IN ('proposed','approved');--> statement-breakpoint
CREATE UNIQUE INDEX "identity_merge_cases_survivor_proof_uq" ON "identity_merge_cases" USING btree ("survivor_proof_challenge_id") WHERE "identity_merge_cases"."survivor_proof_challenge_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "identity_merge_cases_retired_proof_uq" ON "identity_merge_cases" USING btree ("retired_proof_challenge_id") WHERE "identity_merge_cases"."retired_proof_challenge_id" IS NOT NULL;