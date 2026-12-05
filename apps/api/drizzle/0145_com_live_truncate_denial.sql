-- COM-LIVE guard parity: the row-level guards on community_customer_post_comments (one-level replies) and community_business_reviews (purchase verification) do not fire for TRUNCATE.
-- A BEFORE TRUNCATE statement trigger denies it unconditionally, as for the other guarded evidence tables. ADDITIVE and INERT: no row, column or constraint changes.
CREATE FUNCTION community_deny_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'COMMUNITY_TRUNCATE_DENIED (%)', TG_TABLE_NAME USING ERRCODE = 'integrity_constraint_violation';
END $$;--> statement-breakpoint
CREATE TRIGGER community_customer_post_comments_no_truncate BEFORE TRUNCATE ON community_customer_post_comments FOR EACH STATEMENT EXECUTE FUNCTION community_deny_truncate();--> statement-breakpoint
CREATE TRIGGER community_business_reviews_no_truncate BEFORE TRUNCATE ON community_business_reviews FOR EACH STATEMENT EXECUTE FUNCTION community_deny_truncate();--> statement-breakpoint
ALTER TABLE community_customer_post_comments ENABLE ALWAYS TRIGGER community_customer_post_comments_no_truncate;--> statement-breakpoint
ALTER TABLE community_business_reviews ENABLE ALWAYS TRIGGER community_business_reviews_no_truncate;
