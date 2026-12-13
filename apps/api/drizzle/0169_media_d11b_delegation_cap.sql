-- Trigger name sorts after the owner guard (network_publishing_delegation_guard_trg) so the owner-only error is reported first.
-- MEDIA-D11b (Owner directive 2026-12-13: "one administrator and two delegates"): at most TWO simultaneously non-revoked official-publishing
-- delegations. Revocation is terminal and frees a slot. The administrator count is deliberately NOT capped (it would disable the two-approver path).
-- An advisory transaction lock serialises concurrent grants so two inserts cannot both pass the count.
CREATE OR REPLACE FUNCTION network_publishing_delegation_cap() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('network_publishing_delegation_cap'));
  IF (SELECT count(*) FROM network_publishing_delegations WHERE status <> 'revoked') >= 2 THEN
    RAISE EXCEPTION 'at most two official publishing delegations may be open at once; revoke one first' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$fn$;
--> statement-breakpoint
CREATE TRIGGER network_publishing_delegation_limit_trg BEFORE INSERT ON network_publishing_delegations
  FOR EACH ROW EXECUTE FUNCTION network_publishing_delegation_cap();
--> statement-breakpoint
ALTER TABLE network_publishing_delegations ENABLE ALWAYS TRIGGER network_publishing_delegation_limit_trg;
