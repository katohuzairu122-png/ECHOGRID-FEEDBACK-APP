-- Dedicated ephemeral CI database only. No production records, credentials or provider access.
BEGIN;
INSERT INTO users(id,email,full_name,password_hash,status,platform_role) VALUES
 ('10000000-0000-4000-8000-000000000001','gov-restore-prior@example.test','Synthetic prior reviewer','x','active','admin'),
 ('10000000-0000-4000-8000-000000000002','gov-restore-reviewer@example.test','Synthetic reviewer','x','active','admin');
INSERT INTO customers(id,status) VALUES ('10000000-0000-4000-8000-000000000003','active');
INSERT INTO gov_eng_support_cases(id,source_kind,actor_id,request_id,category) VALUES
 ('10000000-0000-4000-8000-000000000004','customer','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000005','technical_issue');
INSERT INTO gov_eng_support_case_events(case_id,revision,from_status,to_status) VALUES ('10000000-0000-4000-8000-000000000004',0,NULL,'open');
UPDATE gov_eng_support_cases SET status='triaged',revision=1 WHERE id='10000000-0000-4000-8000-000000000004';
INSERT INTO gov_eng_support_case_events(case_id,revision,from_status,to_status) VALUES ('10000000-0000-4000-8000-000000000004',1,'open','triaged');
UPDATE gov_eng_support_cases SET status='resolved',revision=2 WHERE id='10000000-0000-4000-8000-000000000004';
INSERT INTO gov_eng_support_case_events(case_id,revision,from_status,to_status) VALUES ('10000000-0000-4000-8000-000000000004',2,'triaged','resolved');
INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,metadata) VALUES
 ('10000000-0000-4000-8000-000000000001','support.case_transitioned','support_case','10000000-0000-4000-8000-000000000004','{"from":"open","to":"triaged"}'),
 ('10000000-0000-4000-8000-000000000001','support.case_transitioned','support_case','10000000-0000-4000-8000-000000000004','{"from":"triaged","to":"resolved"}');
INSERT INTO gov_eng_support_appeals(id,case_id,reason) VALUES ('10000000-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000000004','decision_error');
UPDATE gov_eng_support_appeals SET status='review_required',revision=1,reviewed_by='10000000-0000-4000-8000-000000000002',reviewed_at=now() WHERE id='10000000-0000-4000-8000-000000000006';
INSERT INTO audit_log(actor_user_id,action,entity_type,entity_id,metadata) VALUES
 ('10000000-0000-4000-8000-000000000002','support.appeal_decided','support_case','10000000-0000-4000-8000-000000000004','{"outcome":"review_required"}');
INSERT INTO gov_eng_complaints(id,reporter_kind,reporter_id,request_id,target_user_id,target_kind,reason) VALUES ('10000000-0000-4000-8000-000000000007','customer','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000000001','platform_admin','other');
INSERT INTO gov_eng_complaint_events(complaint_id,revision,actor_id,action,status) VALUES ('10000000-0000-4000-8000-000000000007',0,'10000000-0000-4000-8000-000000000003','submitted','open');
COMMIT;
