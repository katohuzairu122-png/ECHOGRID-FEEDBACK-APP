-- Compare only the synthetic fixture and the migration ledger. No export of customer records.
DO $$
BEGIN
 IF (SELECT count(*) FROM gov_eng_support_cases WHERE id='10000000-0000-4000-8000-000000000004' AND status='resolved' AND revision=2)<>1 THEN RAISE EXCEPTION 'case not restored'; END IF;
 IF (SELECT count(*) FROM gov_eng_support_case_events WHERE case_id='10000000-0000-4000-8000-000000000004')<>3 THEN RAISE EXCEPTION 'event chain not restored'; END IF;
 IF (SELECT count(*) FROM gov_eng_support_appeals WHERE case_id='10000000-0000-4000-8000-000000000004' AND status='review_required' AND revision=1 AND reviewed_by='10000000-0000-4000-8000-000000000002')<>1 THEN RAISE EXCEPTION 'appeal not restored'; END IF;
 IF (SELECT count(*) FROM audit_log WHERE entity_type='support_case' AND entity_id='10000000-0000-4000-8000-000000000004' AND action IN ('support.case_transitioned','support.appeal_decided'))<>3 THEN RAISE EXCEPTION 'audit not restored'; END IF;
 IF (SELECT count(*) FROM gov_eng_complaints WHERE id='10000000-0000-4000-8000-000000000007' AND status='open' AND revision=0)<>1 THEN RAISE EXCEPTION 'confidential case not restored'; END IF;
 IF (SELECT count(*) FROM gov_eng_complaint_events WHERE complaint_id='10000000-0000-4000-8000-000000000007' AND action='submitted' AND revision=0)<>1 THEN RAISE EXCEPTION 'confidential event not restored'; END IF;
END;
$$;
SELECT md5(string_agg(created_at::text, ',' ORDER BY id)) FROM drizzle.__drizzle_migrations;
SELECT md5(row_to_json(c)::text) FROM gov_eng_support_cases c WHERE id='10000000-0000-4000-8000-000000000004';
SELECT md5(string_agg(row_to_json(e)::text, ',' ORDER BY revision)) FROM gov_eng_support_case_events e WHERE case_id='10000000-0000-4000-8000-000000000004';
SELECT md5(row_to_json(a)::text) FROM gov_eng_support_appeals a WHERE id='10000000-0000-4000-8000-000000000006';
SELECT md5(string_agg(row_to_json(l)::text, ',' ORDER BY id)) FROM audit_log l WHERE entity_type='support_case' AND entity_id='10000000-0000-4000-8000-000000000004';
SELECT md5(row_to_json(c)::text) FROM gov_eng_complaints c WHERE id='10000000-0000-4000-8000-000000000007';
SELECT md5(row_to_json(e)::text) FROM gov_eng_complaint_events e WHERE complaint_id='10000000-0000-4000-8000-000000000007';
