CREATE TABLE "loyalty_cashback_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"entry_type" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"reverses_entry_id" uuid,
	"reference" text,
	"idempotency_key" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_cashback_ledger_type_check" CHECK ("loyalty_cashback_ledger"."entry_type" IN ('accrual','redemption','reversal')),
	CONSTRAINT "loyalty_cashback_ledger_amount_check" CHECK ("loyalty_cashback_ledger"."amount_minor" <> 0 AND (("loyalty_cashback_ledger"."entry_type" = 'accrual' AND "loyalty_cashback_ledger"."amount_minor" > 0) OR ("loyalty_cashback_ledger"."entry_type" = 'redemption' AND "loyalty_cashback_ledger"."amount_minor" < 0) OR "loyalty_cashback_ledger"."entry_type" = 'reversal')),
	CONSTRAINT "loyalty_cashback_ledger_reversal_ref" CHECK (("loyalty_cashback_ledger"."entry_type" = 'reversal') = ("loyalty_cashback_ledger"."reverses_entry_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "loyalty_coalition_liability_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coalition_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"allocation_key" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"total_minor" integer NOT NULL,
	"share_bps" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_coalition_liability_amount_check" CHECK ("loyalty_coalition_liability_entries"."amount_minor" >= 0 AND "loyalty_coalition_liability_entries"."total_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "loyalty_coalition_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coalition_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"state" text DEFAULT 'invited' NOT NULL,
	"share_bps" integer,
	"consented_by" uuid,
	"consented_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_coalition_members_state_check" CHECK ("loyalty_coalition_members"."state" IN ('invited','consented','withdrawn')),
	CONSTRAINT "loyalty_coalition_members_share_check" CHECK ("loyalty_coalition_members"."share_bps" IS NULL OR ("loyalty_coalition_members"."share_bps" >= 0 AND "loyalty_coalition_members"."share_bps" <= 10000)),
	CONSTRAINT "loyalty_coalition_members_consent_check" CHECK (("loyalty_coalition_members"."state" = 'consented') = ("loyalty_coalition_members"."consented_at" IS NOT NULL) OR "loyalty_coalition_members"."state" = 'withdrawn')
);
--> statement-breakpoint
CREATE TABLE "loyalty_coalitions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_coalitions_status_check" CHECK ("loyalty_coalitions"."status" IN ('draft','active','suspended'))
);
--> statement-breakpoint
CREATE TABLE "loyalty_family_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"family" text NOT NULL,
	"config" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"accepted_version" text,
	"activated_by" uuid,
	"activated_at" timestamp with time zone,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_family_settings_family_check" CHECK ("loyalty_family_settings"."family" IN ('referral','cashback','subscription','coalition')),
	CONSTRAINT "loyalty_family_settings_status_check" CHECK ("loyalty_family_settings"."status" IN ('draft','active','paused')),
	CONSTRAINT "loyalty_family_settings_active_stamp" CHECK (("loyalty_family_settings"."status" = 'active') = ("loyalty_family_settings"."activated_at" IS NOT NULL) OR "loyalty_family_settings"."status" = 'paused')
);
--> statement-breakpoint
CREATE TABLE "loyalty_membership_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_minor" integer NOT NULL,
	"currency" text NOT NULL,
	"interval_days" integer NOT NULL,
	"benefits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_membership_plans_status_check" CHECK ("loyalty_membership_plans"."status" IN ('draft','active','retired')),
	CONSTRAINT "loyalty_membership_plans_values_check" CHECK ("loyalty_membership_plans"."price_minor" >= 0 AND "loyalty_membership_plans"."interval_days" >= 1)
);
--> statement-breakpoint
CREATE TABLE "loyalty_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"payment_reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_memberships_status_check" CHECK ("loyalty_memberships"."status" IN ('pending','active','past_due','cancelled','expired'))
);
--> statement-breakpoint
CREATE TABLE "loyalty_referrals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"referrer_customer_id" uuid NOT NULL,
	"invitee_customer_id" uuid,
	"code" text NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"reject_reason" text,
	"attributed_at" timestamp with time zone,
	"qualified_at" timestamp with time zone,
	"rewarded_at" timestamp with time zone,
	"reward_points_referrer" integer,
	"reward_points_invitee" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_referrals_status_check" CHECK ("loyalty_referrals"."status" IN ('invited','attributed','qualified','rewarded','rejected')),
	CONSTRAINT "loyalty_referrals_no_self_check" CHECK ("loyalty_referrals"."invitee_customer_id" IS NULL OR "loyalty_referrals"."invitee_customer_id" <> "loyalty_referrals"."referrer_customer_id"),
	CONSTRAINT "loyalty_referrals_reward_stamp" CHECK (("loyalty_referrals"."status" = 'rewarded') = ("loyalty_referrals"."rewarded_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "loyalty_transition_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"from_program_id" uuid,
	"to_program_id" uuid NOT NULL,
	"status" text DEFAULT 'previewed' NOT NULL,
	"idempotency_key" text NOT NULL,
	"impact" jsonb NOT NULL,
	"requested_by" uuid NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"executed_at" timestamp with time zone,
	"failure_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_transition_runs_status_check" CHECK ("loyalty_transition_runs"."status" IN ('previewed','approved','executing','executed','failed'))
);
--> statement-breakpoint
ALTER TABLE "business_appearance" ADD COLUMN "primary_color" text;--> statement-breakpoint
ALTER TABLE "business_appearance" ADD COLUMN "secondary_color" text;--> statement-breakpoint
ALTER TABLE "business_appearance" ADD COLUMN "accent_color" text;--> statement-breakpoint
ALTER TABLE "loyalty_cashback_ledger" ADD CONSTRAINT "loyalty_cashback_ledger_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_cashback_ledger" ADD CONSTRAINT "loyalty_cashback_ledger_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_coalition_liability_entries" ADD CONSTRAINT "loyalty_coalition_liability_entries_coalition_id_loyalty_coalitions_id_fk" FOREIGN KEY ("coalition_id") REFERENCES "public"."loyalty_coalitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_coalition_liability_entries" ADD CONSTRAINT "loyalty_coalition_liability_entries_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_coalition_members" ADD CONSTRAINT "loyalty_coalition_members_coalition_id_loyalty_coalitions_id_fk" FOREIGN KEY ("coalition_id") REFERENCES "public"."loyalty_coalitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_coalition_members" ADD CONSTRAINT "loyalty_coalition_members_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_coalitions" ADD CONSTRAINT "loyalty_coalitions_owner_business_id_businesses_id_fk" FOREIGN KEY ("owner_business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_family_settings" ADD CONSTRAINT "loyalty_family_settings_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_membership_plans" ADD CONSTRAINT "loyalty_membership_plans_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_memberships" ADD CONSTRAINT "loyalty_memberships_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_memberships" ADD CONSTRAINT "loyalty_memberships_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_membership_plans_id_business_uq" ON "loyalty_membership_plans" USING btree ("id","business_id");--> statement-breakpoint
ALTER TABLE "loyalty_memberships" ADD CONSTRAINT "loyalty_memberships_plan_business_fk" FOREIGN KEY ("plan_id","business_id") REFERENCES "public"."loyalty_membership_plans"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_referrals" ADD CONSTRAINT "loyalty_referrals_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_referrals" ADD CONSTRAINT "loyalty_referrals_referrer_customer_id_customers_id_fk" FOREIGN KEY ("referrer_customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_referrals" ADD CONSTRAINT "loyalty_referrals_invitee_customer_id_customers_id_fk" FOREIGN KEY ("invitee_customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transition_runs" ADD CONSTRAINT "loyalty_transition_runs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transition_runs" ADD CONSTRAINT "loyalty_transition_runs_to_programme_fk" FOREIGN KEY ("to_program_id","business_id") REFERENCES "public"."loyalty_programs"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_cashback_ledger_idempotency_uq" ON "loyalty_cashback_ledger" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_cashback_ledger_reversal_uq" ON "loyalty_cashback_ledger" USING btree ("reverses_entry_id") WHERE "loyalty_cashback_ledger"."reverses_entry_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "loyalty_cashback_ledger_customer_idx" ON "loyalty_cashback_ledger" USING btree ("business_id","customer_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_coalition_liability_uq" ON "loyalty_coalition_liability_entries" USING btree ("coalition_id","allocation_key","business_id");--> statement-breakpoint
CREATE INDEX "loyalty_coalition_liability_business_idx" ON "loyalty_coalition_liability_entries" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_coalition_members_uq" ON "loyalty_coalition_members" USING btree ("coalition_id","business_id");--> statement-breakpoint
CREATE INDEX "loyalty_coalition_members_business_idx" ON "loyalty_coalition_members" USING btree ("business_id");--> statement-breakpoint
CREATE INDEX "loyalty_coalitions_owner_idx" ON "loyalty_coalitions" USING btree ("owner_business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_family_settings_business_family_uq" ON "loyalty_family_settings" USING btree ("business_id","family");--> statement-breakpoint
CREATE INDEX "loyalty_membership_plans_business_idx" ON "loyalty_membership_plans" USING btree ("business_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_memberships_live_uq" ON "loyalty_memberships" USING btree ("business_id","customer_id") WHERE "loyalty_memberships"."status" IN ('pending','active','past_due');--> statement-breakpoint
CREATE INDEX "loyalty_memberships_business_idx" ON "loyalty_memberships" USING btree ("business_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_referrals_code_uq" ON "loyalty_referrals" USING btree ("business_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_referrals_invitee_uq" ON "loyalty_referrals" USING btree ("business_id","invitee_customer_id") WHERE "loyalty_referrals"."invitee_customer_id" IS NOT NULL AND "loyalty_referrals"."status" <> 'rejected';--> statement-breakpoint
CREATE INDEX "loyalty_referrals_referrer_idx" ON "loyalty_referrals" USING btree ("business_id","referrer_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_transition_runs_idempotency_uq" ON "loyalty_transition_runs" USING btree ("business_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "loyalty_transition_runs_one_open_uq" ON "loyalty_transition_runs" USING btree ("business_id") WHERE "loyalty_transition_runs"."status" IN ('previewed','approved','executing');--> statement-breakpoint
CREATE INDEX "loyalty_transition_runs_business_idx" ON "loyalty_transition_runs" USING btree ("business_id","created_at");--> statement-breakpoint
ALTER TABLE "business_appearance" ADD CONSTRAINT "business_appearance_primary_color_check" CHECK ("business_appearance"."primary_color" IS NULL OR "business_appearance"."primary_color" ~ '^#[0-9a-fA-F]{6}$');--> statement-breakpoint
ALTER TABLE "business_appearance" ADD CONSTRAINT "business_appearance_secondary_color_check" CHECK ("business_appearance"."secondary_color" IS NULL OR "business_appearance"."secondary_color" ~ '^#[0-9a-fA-F]{6}$');--> statement-breakpoint
ALTER TABLE "business_appearance" ADD CONSTRAINT "business_appearance_accent_color_check" CHECK ("business_appearance"."accent_color" IS NULL OR "business_appearance"."accent_color" ~ '^#[0-9a-fA-F]{6}$');--> statement-breakpoint
CREATE OR REPLACE FUNCTION loyalty_family_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER loyalty_cashback_ledger_no_update_delete BEFORE UPDATE OR DELETE ON loyalty_cashback_ledger FOR EACH ROW EXECUTE FUNCTION loyalty_family_ledger_immutable();
--> statement-breakpoint
CREATE TRIGGER loyalty_coalition_liability_no_update_delete BEFORE UPDATE OR DELETE ON loyalty_coalition_liability_entries FOR EACH ROW EXECUTE FUNCTION loyalty_family_ledger_immutable();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION loyalty_family_truncate_denied() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'loyalty family ledgers are append-only (TRUNCATE on %)', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER loyalty_cashback_ledger_no_truncate BEFORE TRUNCATE ON loyalty_cashback_ledger FOR EACH STATEMENT EXECUTE FUNCTION loyalty_family_truncate_denied();
--> statement-breakpoint
ALTER TABLE loyalty_cashback_ledger ENABLE ALWAYS TRIGGER loyalty_cashback_ledger_no_truncate;
--> statement-breakpoint
CREATE TRIGGER loyalty_coalition_liability_entries_no_truncate BEFORE TRUNCATE ON loyalty_coalition_liability_entries FOR EACH STATEMENT EXECUTE FUNCTION loyalty_family_truncate_denied();
--> statement-breakpoint
ALTER TABLE loyalty_coalition_liability_entries ENABLE ALWAYS TRIGGER loyalty_coalition_liability_entries_no_truncate;
