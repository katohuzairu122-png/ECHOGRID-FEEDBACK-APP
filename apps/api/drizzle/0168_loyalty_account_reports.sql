CREATE TABLE loyalty_account_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES loyalty_accounts(id) ON DELETE RESTRICT,
  reporter_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN ('fraud_or_scam','hate_or_harassment','threats','impersonation','personal_data','spam_or_duplicate')),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 300),
  purchase_event_id uuid REFERENCES loyalty_purchase_events(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','reviewed')),
  reviewed_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  review_reason text CHECK (review_reason IS NULL OR char_length(btrim(review_reason)) BETWEEN 1 AND 300),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, request_id),
  CHECK ((status='open' AND reviewed_by IS NULL AND review_reason IS NULL AND reviewed_at IS NULL)
      OR (status<>'open' AND reviewed_by IS NOT NULL AND review_reason IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_by<>reporter_user_id))
);
--> statement-breakpoint
CREATE INDEX loyalty_account_reports_account_idx ON loyalty_account_reports(business_id,account_id,created_at DESC,id);
--> statement-breakpoint
CREATE INDEX loyalty_account_reports_queue_idx ON loyalty_account_reports(status,created_at,id);
--> statement-breakpoint
CREATE FUNCTION loyalty_account_report_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'report deletion requires approved retention workflow'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'open' OR NOT EXISTS (SELECT 1 FROM loyalty_accounts a
      JOIN business_customer_memberships m ON m.customer_id=a.customer_id AND m.business_id=a.business_id
      WHERE a.id=NEW.account_id AND a.business_id=NEW.business_id AND NOT a.is_deleted AND NOT m.is_deleted
      AND (a.membership_id IS NULL OR a.membership_id=m.id)) THEN RAISE EXCEPTION 'report requires owned membership'; END IF;
    IF NEW.purchase_event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM loyalty_purchase_events p
      WHERE p.id=NEW.purchase_event_id AND p.business_id=NEW.business_id AND p.loyalty_account_id=NEW.account_id)
      THEN RAISE EXCEPTION 'report evidence scope mismatch'; END IF;
  ELSE
    IF OLD.status <> 'open' OR NEW.status NOT IN ('reviewed','dismissed')
      OR ROW(NEW.id,NEW.business_id,NEW.account_id,NEW.reporter_user_id,NEW.request_id,NEW.reason_code,NEW.reason,NEW.purchase_event_id,NEW.created_at)
        IS DISTINCT FROM ROW(OLD.id,OLD.business_id,OLD.account_id,OLD.reporter_user_id,OLD.request_id,OLD.reason_code,OLD.reason,OLD.purchase_event_id,OLD.created_at)
      OR EXISTS (SELECT 1 FROM user_business_roles g WHERE g.business_id=NEW.business_id AND g.user_id=NEW.reviewed_by AND g.deleted_at IS NULL)
      THEN RAISE EXCEPTION 'report review transition refused'; END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER loyalty_account_report_guard_trg BEFORE INSERT OR UPDATE OR DELETE ON loyalty_account_reports FOR EACH ROW EXECUTE FUNCTION loyalty_account_report_guard();
--> statement-breakpoint
ALTER TABLE loyalty_account_reports ENABLE ALWAYS TRIGGER loyalty_account_report_guard_trg;
--> statement-breakpoint
CREATE TRIGGER loyalty_account_report_no_truncate BEFORE TRUNCATE ON loyalty_account_reports FOR EACH STATEMENT EXECUTE FUNCTION network_truncate_denied();
--> statement-breakpoint
ALTER TABLE loyalty_account_reports ENABLE ALWAYS TRIGGER loyalty_account_report_no_truncate;
