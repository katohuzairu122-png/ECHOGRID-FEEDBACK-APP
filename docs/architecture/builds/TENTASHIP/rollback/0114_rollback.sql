-- ROLLBACK EVIDENCE for migration 0114 (b2b_admin_partnership_moderation). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE columns + CONSTRAINT SWAP; data-bearing (refuse if admin data exists). The actor_role backfill (0114 UPDATE) is derived data and is simply dropped with the column.
-- Platform-admin moderation evidence cannot be represented by the 0111 constraints, so rollback refuses once any admin-attributed row exists.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0114).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_partnership_events WHERE actor_role = 'platform_admin') THEN
    RAISE EXCEPTION '0114 rollback refused: platform-admin partnership events exist';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_partnerships WHERE terminated_by_platform_admin_id IS NOT NULL OR termination_reason IS NOT NULL) THEN
    RAISE EXCEPTION '0114 rollback refused: admin-terminated partnerships exist';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_moderation_actions WHERE partnership_id IS NOT NULL OR action_type = 'terminate_partnership') THEN
    RAISE EXCEPTION '0114 rollback refused: partnership-scoped moderation actions exist';
  END IF;
END
$$;
ALTER TABLE b2b_partnership_events DROP CONSTRAINT b2b_partnership_events_actor_context;
ALTER TABLE b2b_partnerships DROP CONSTRAINT b2b_partnerships_termination_reason_length;
ALTER TABLE b2b_partnerships DROP CONSTRAINT b2b_partnerships_termination_evidence;
ALTER TABLE b2b_moderation_actions DROP CONSTRAINT b2b_moderation_actions_type_valid;
ALTER TABLE b2b_moderation_actions DROP CONSTRAINT b2b_moderation_actions_partnership_id_b2b_partnerships_id_fk;
DROP INDEX b2b_moderation_actions_partnership_idx;
ALTER TABLE b2b_partnerships DROP CONSTRAINT b2b_partnerships_terminated_by_platform_admin_id_users_id_fk;
ALTER TABLE b2b_moderation_actions DROP COLUMN partnership_id;
ALTER TABLE b2b_partnerships DROP COLUMN termination_reason;
ALTER TABLE b2b_partnerships DROP COLUMN terminated_by_platform_admin_id;
ALTER TABLE b2b_partnership_events DROP COLUMN actor_role;
ALTER TABLE b2b_partnership_events ADD CONSTRAINT b2b_partnership_events_actor_pair CHECK (("b2b_partnership_events"."actor_business_id" IS NULL) = ("b2b_partnership_events"."actor_user_id" IS NULL));
ALTER TABLE b2b_partnerships ADD CONSTRAINT b2b_partnerships_termination_evidence CHECK (("b2b_partnerships"."status" = 'terminated') = ("b2b_partnerships"."terminated_at" IS NOT NULL AND "b2b_partnerships"."terminated_by_business_id" IS NOT NULL AND "b2b_partnerships"."terminated_by_user_id" IS NOT NULL));
ALTER TABLE b2b_moderation_actions ADD CONSTRAINT b2b_moderation_actions_type_valid CHECK ("b2b_moderation_actions"."action_type" IN ('restrict_participation','restore_participation','suspend_partnership','reinstate_partnership'));
COMMIT;
