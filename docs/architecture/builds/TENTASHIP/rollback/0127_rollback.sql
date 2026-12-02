-- ROLLBACK EVIDENCE for migration 0127 (communication_policies, communication_suppressions, communication_campaigns, communication_deliveries). NOT EXECUTED against any shared
-- database. Run only on Owner instruction, in a transaction, after a restore point. 0127 is purely additive (four tables, five guard functions, nine triggers). It refuses to run
-- once any row exists, because dropping the tables deletes opt-outs and the delivery audit history. Afterwards delete the newest drizzle ledger row (0127).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM communication_policies) OR EXISTS (SELECT 1 FROM communication_suppressions) OR EXISTS (SELECT 1 FROM communication_campaigns) OR EXISTS (SELECT 1 FROM communication_deliveries) THEN
    RAISE EXCEPTION '0127 rollback refused: communication rows exist and would be deleted';
  END IF;
END
$$;
DROP TRIGGER communication_deliveries_tenant_check_trg ON communication_deliveries;
DROP TRIGGER communication_deliveries_no_truncate ON communication_deliveries;
DROP TRIGGER communication_deliveries_guard_trg ON communication_deliveries;
DROP TRIGGER communication_campaigns_no_truncate ON communication_campaigns;
DROP TRIGGER communication_campaigns_guard_trg ON communication_campaigns;
DROP TRIGGER communication_suppressions_no_truncate ON communication_suppressions;
DROP TRIGGER communication_suppressions_guard_trg ON communication_suppressions;
DROP TRIGGER communication_policies_no_truncate ON communication_policies;
DROP TRIGGER communication_policies_guard_trg ON communication_policies;
DROP FUNCTION communication_deliveries_tenant_check();
DROP FUNCTION communication_deliveries_guard();
DROP FUNCTION communication_campaigns_guard();
DROP FUNCTION communication_suppressions_guard();
DROP FUNCTION communication_policies_guard();
DROP TABLE communication_deliveries;
DROP TABLE communication_campaigns;
DROP TABLE communication_suppressions;
DROP TABLE communication_policies;
COMMIT;
