-- PCC-18 (PCC-05 within ACCESS_MODEL_01 D3, option A): tamper-evident customer moderation history.
--
-- customer_sanctions was append-only by application convention only (the repository has no update or delete). This migration adds
--   1. a per-customer SHA-256 hash chain (chain_seq, prev_hash, entry_hash), filled by a BEFORE INSERT trigger so no application
--      code can forget or forge it;
--   2. a database guard that refuses UPDATE, DELETE and TRUNCATE (same pattern as audit_log, migration 0085);
--   3. customer_sanctions_chain_status(customer), a read-only verifier the platform console calls.
--
-- Stated plainly (same limits as 0085): the table owner or a superuser can still disable or drop the trigger, so this is a tripwire
-- against defects and ordinary-DML abuse plus a way to PROVE an edit or a gap happened, not a defence against a compromised owner
-- credential. Deleting the LAST entry leaves a valid chain; that is why every sanction is also audited (audit_log is itself immutable)
-- with its sanctionId and entryHash, and the console reports a suspected tail truncation when the audit trail has more entries.
--
-- The one permitted UPDATE is PostgreSQL's own ON DELETE SET NULL on actor_user_id (recognised by shape AND by trigger nesting).
-- actor_user_id is therefore deliberately NOT part of the hash.
--
-- Existing rows are SEALED as found: the backfill numbers them per customer in (created_at, id) order and hashes them. It does not
-- change action, reason, suspended_until, actor_user_id or created_at, and it cannot prove that history was intact before this migration.
-- Applying this migration to any shared database needs the Owner's explicit authorization (docs/MIGRATION-GOVERNANCE.md).
ALTER TABLE "customer_sanctions" ADD COLUMN "chain_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customer_sanctions" ADD COLUMN "prev_hash" text;--> statement-breakpoint
ALTER TABLE "customer_sanctions" ADD COLUMN "entry_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_sanction_entry_hash(
  p_prev text, p_id uuid, p_customer uuid, p_seq bigint, p_action text, p_reason text, p_until timestamptz, p_created timestamptz
) RETURNS text
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
  SELECT encode(sha256(convert_to(
    'customer_sanction.v1|' || coalesce(p_prev, '') || '|' || p_id::text || '|' || p_customer::text || '|' || p_seq::text || '|' || p_action
    || '|' || length(p_reason)::text || '|' || p_reason || '|'
    || coalesce(to_char(p_until AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '') || '|'
    || to_char(p_created AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'UTF8')), 'hex')
$$;
--> statement-breakpoint
DO $$
DECLARE r record; prev text; cur uuid; seq bigint; h text;
BEGIN
  FOR r IN SELECT * FROM customer_sanctions ORDER BY customer_id, created_at, id LOOP
    IF cur IS DISTINCT FROM r.customer_id THEN cur := r.customer_id; prev := NULL; seq := 0; END IF;
    seq := seq + 1;
    h := customer_sanction_entry_hash(prev, r.id, r.customer_id, seq, r.action, r.reason, r.suspended_until, r.created_at);
    UPDATE customer_sanctions SET chain_seq = seq, prev_hash = prev, entry_hash = h WHERE id = r.id;
    prev := h;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX "customer_sanctions_chain_uq" ON "customer_sanctions" USING btree ("customer_id","chain_seq");--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_sanctions_chain_fill() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE last_seq bigint; last_hash text;
BEGIN
  -- Serialise appends per customer: the sanction route already updates the customer row in the same transaction.
  PERFORM 1 FROM customers WHERE id = NEW.customer_id FOR UPDATE;
  SELECT chain_seq, entry_hash INTO last_seq, last_hash FROM customer_sanctions WHERE customer_id = NEW.customer_id ORDER BY chain_seq DESC LIMIT 1;
  NEW.chain_seq := coalesce(last_seq, 0) + 1;
  NEW.prev_hash := last_hash;
  NEW.entry_hash := customer_sanction_entry_hash(NEW.prev_hash, NEW.id, NEW.customer_id, NEW.chain_seq, NEW.action, NEW.reason, NEW.suspended_until, NEW.created_at);
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER customer_sanctions_chain_fill_trg BEFORE INSERT ON customer_sanctions
  FOR EACH ROW EXECUTE FUNCTION customer_sanctions_chain_fill();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_sanctions_immutability_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND pg_trigger_depth() > 1
     AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id')
     AND NEW.actor_user_id IS NULL AND OLD.actor_user_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'CUSTOMER_SANCTIONS_IMMUTABLE (%)', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER customer_sanctions_immutability_guard_trg BEFORE UPDATE OR DELETE ON customer_sanctions
  FOR EACH ROW EXECUTE FUNCTION customer_sanctions_immutability_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_sanctions_truncate_denied() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'CUSTOMER_SANCTIONS_TRUNCATE_DENIED' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER customer_sanctions_no_truncate BEFORE TRUNCATE ON customer_sanctions
  FOR EACH STATEMENT EXECUTE FUNCTION customer_sanctions_truncate_denied();
--> statement-breakpoint
ALTER TABLE customer_sanctions ENABLE ALWAYS TRIGGER customer_sanctions_chain_fill_trg;
--> statement-breakpoint
ALTER TABLE customer_sanctions ENABLE ALWAYS TRIGGER customer_sanctions_immutability_guard_trg;
--> statement-breakpoint
ALTER TABLE customer_sanctions ENABLE ALWAYS TRIGGER customer_sanctions_no_truncate;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION customer_sanctions_chain_status(p_customer uuid)
RETURNS TABLE(valid boolean, entries bigint, first_broken_seq bigint)
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public
AS $$
DECLARE r record; prev text := NULL; expected bigint := 0; n bigint := 0; broken bigint := NULL;
BEGIN
  FOR r IN SELECT * FROM customer_sanctions WHERE customer_id = p_customer ORDER BY chain_seq LOOP
    n := n + 1; expected := expected + 1;
    IF broken IS NULL AND (
         r.chain_seq <> expected
         OR r.prev_hash IS DISTINCT FROM prev
         OR r.entry_hash <> customer_sanction_entry_hash(r.prev_hash, r.id, r.customer_id, r.chain_seq, r.action, r.reason, r.suspended_until, r.created_at)
       ) THEN
      broken := r.chain_seq;
    END IF;
    prev := r.entry_hash;
  END LOOP;
  RETURN QUERY SELECT broken IS NULL, n, broken;
END;
$$;
