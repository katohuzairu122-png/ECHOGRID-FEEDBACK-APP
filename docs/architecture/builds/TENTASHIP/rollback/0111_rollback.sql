-- ROLLBACK EVIDENCE for migration 0111 (lumpy_nocturne). NOT EXECUTED against any shared database. Run only on Owner instruction, in a transaction, after a restore point.
-- Classification: ADDITIVE; data-bearing (refuse if rows exist).
-- Eight B2B messaging/proposal/moderation/notification tables, lifecycle guard triggers on the 0110 tables, and their guard functions. All evidence tables are append-only; refuse once any row exists. 0110 tables are handled by the 0110 rollback.
-- Roll back strictly in descending order (0121 first). Afterwards delete the newest drizzle ledger row (0111).
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM b2b_message_reads) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_message_reads rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_messages) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_messages rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_moderation_actions) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_moderation_actions rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_notification_reads) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_notification_reads rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_notifications) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_notifications rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_proposal_events) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_proposal_events rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_proposals) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_proposals rows exist and would be deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM b2b_abuse_reports) THEN
    RAISE EXCEPTION '0111 rollback refused: b2b_abuse_reports rows exist and would be deleted';
  END IF;
END
$$;
DROP TABLE b2b_message_reads;
DROP TABLE b2b_messages;
DROP TABLE b2b_moderation_actions;
DROP TABLE b2b_notification_reads;
DROP TABLE b2b_notifications;
DROP TABLE b2b_proposal_events;
DROP TABLE b2b_proposals;
DROP TABLE b2b_abuse_reports;
DROP TRIGGER b2b_requests_lifecycle_guard ON b2b_partnership_requests;
DROP TRIGGER b2b_partnerships_lifecycle_guard ON b2b_partnerships;
DROP TRIGGER b2b_request_events_append_only ON b2b_partnership_request_events;
DROP TRIGGER b2b_partnership_events_append_only ON b2b_partnership_events;
DROP TRIGGER b2b_requests_no_truncate ON b2b_partnership_requests;
DROP TRIGGER b2b_partnerships_no_truncate ON b2b_partnerships;
DROP TRIGGER b2b_request_events_no_truncate ON b2b_partnership_request_events;
DROP TRIGGER b2b_partnership_events_no_truncate ON b2b_partnership_events;
DROP FUNCTION b2b_abuse_report_guard();
DROP FUNCTION b2b_proposal_guard();
DROP FUNCTION b2b_message_guard();
DROP FUNCTION b2b_partnership_lifecycle_guard();
DROP FUNCTION b2b_request_lifecycle_guard();
DROP FUNCTION b2b_no_truncate();
DROP FUNCTION b2b_append_only_guard();
COMMIT;
