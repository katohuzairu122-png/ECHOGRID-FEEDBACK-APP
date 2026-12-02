CREATE TABLE "kiosk_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"terminal_id" uuid NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"nonce" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kiosk_checkins_nonce_check" CHECK ("kiosk_checkins"."nonce" ~ '^[A-Za-z0-9_-]{16,64}$')
);
--> statement-breakpoint
CREATE TABLE "kiosk_terminals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"label" text NOT NULL,
	"credential_hash" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	CONSTRAINT "kiosk_terminals_status_check" CHECK ("kiosk_terminals"."status" IN ('active', 'revoked')),
	CONSTRAINT "kiosk_terminals_label_check" CHECK (char_length("kiosk_terminals"."label") BETWEEN 1 AND 60),
	CONSTRAINT "kiosk_terminals_hash_check" CHECK ("kiosk_terminals"."credential_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "kiosk_terminals_revoked_check" CHECK (("kiosk_terminals"."status" = 'revoked') = ("kiosk_terminals"."revoked_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "kiosk_checkins" ADD CONSTRAINT "kiosk_checkins_terminal_id_kiosk_terminals_id_fk" FOREIGN KEY ("terminal_id") REFERENCES "public"."kiosk_terminals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_checkins" ADD CONSTRAINT "kiosk_checkins_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_checkins" ADD CONSTRAINT "kiosk_checkins_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_checkins" ADD CONSTRAINT "kiosk_checkins_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_terminals" ADD CONSTRAINT "kiosk_terminals_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_terminals" ADD CONSTRAINT "kiosk_terminals_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "kiosk_checkins_terminal_nonce_uq" ON "kiosk_checkins" USING btree ("terminal_id","nonce");--> statement-breakpoint
CREATE INDEX "kiosk_checkins_customer_idx" ON "kiosk_checkins" USING btree ("business_id","customer_id","created_at");--> statement-breakpoint
CREATE INDEX "kiosk_terminals_business_status_idx" ON "kiosk_terminals" USING btree ("business_id","status");--> statement-breakpoint
CREATE FUNCTION kiosk_terminals_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'kiosk rows are never deleted or truncated';
  END IF;
  IF NEW.business_id <> OLD.business_id OR NEW.branch_id <> OLD.branch_id OR NEW.credential_hash <> OLD.credential_hash OR NEW.created_at <> OLD.created_at OR NEW.label <> OLD.label THEN
    RAISE EXCEPTION 'kiosk_terminals identity and credential are immutable (register a new terminal to rotate)';
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'a revoked kiosk terminal cannot change or be revived';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION kiosk_terminals_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM branches b WHERE b.id = NEW.branch_id AND b.business_id = NEW.business_id) THEN
    RAISE EXCEPTION 'a kiosk terminal must be bound to a branch of its own business';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION kiosk_checkins_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'kiosk_checkins is append-only';
END
$$;
--> statement-breakpoint
CREATE FUNCTION kiosk_checkins_tenant_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM kiosk_terminals t WHERE t.id = NEW.terminal_id AND t.business_id = NEW.business_id AND t.branch_id = NEW.branch_id AND t.status = 'active') THEN
    RAISE EXCEPTION 'a kiosk check-in must come from an active terminal of the same business and branch';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER kiosk_terminals_guard_trg BEFORE UPDATE OR DELETE ON kiosk_terminals FOR EACH ROW EXECUTE FUNCTION kiosk_terminals_guard();
--> statement-breakpoint
ALTER TABLE kiosk_terminals ENABLE ALWAYS TRIGGER kiosk_terminals_guard_trg;
--> statement-breakpoint
CREATE TRIGGER kiosk_terminals_no_truncate BEFORE TRUNCATE ON kiosk_terminals FOR EACH STATEMENT EXECUTE FUNCTION kiosk_terminals_guard();
--> statement-breakpoint
ALTER TABLE kiosk_terminals ENABLE ALWAYS TRIGGER kiosk_terminals_no_truncate;
--> statement-breakpoint
CREATE TRIGGER kiosk_terminals_tenant_check_trg BEFORE INSERT ON kiosk_terminals FOR EACH ROW EXECUTE FUNCTION kiosk_terminals_tenant_check();
--> statement-breakpoint
ALTER TABLE kiosk_terminals ENABLE ALWAYS TRIGGER kiosk_terminals_tenant_check_trg;
--> statement-breakpoint
CREATE TRIGGER kiosk_checkins_guard_trg BEFORE UPDATE OR DELETE ON kiosk_checkins FOR EACH ROW EXECUTE FUNCTION kiosk_checkins_guard();
--> statement-breakpoint
ALTER TABLE kiosk_checkins ENABLE ALWAYS TRIGGER kiosk_checkins_guard_trg;
--> statement-breakpoint
CREATE TRIGGER kiosk_checkins_no_truncate BEFORE TRUNCATE ON kiosk_checkins FOR EACH STATEMENT EXECUTE FUNCTION kiosk_checkins_guard();
--> statement-breakpoint
ALTER TABLE kiosk_checkins ENABLE ALWAYS TRIGGER kiosk_checkins_no_truncate;
--> statement-breakpoint
CREATE TRIGGER kiosk_checkins_tenant_check_trg BEFORE INSERT ON kiosk_checkins FOR EACH ROW EXECUTE FUNCTION kiosk_checkins_tenant_check();
--> statement-breakpoint
ALTER TABLE kiosk_checkins ENABLE ALWAYS TRIGGER kiosk_checkins_tenant_check_trg;
