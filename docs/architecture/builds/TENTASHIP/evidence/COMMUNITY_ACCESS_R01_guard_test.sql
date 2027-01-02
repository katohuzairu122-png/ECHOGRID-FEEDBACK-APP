BEGIN;
\i drizzle/0217_community_self_service_guard.sql
DO $t$
DECLARE u uuid; b uuid; b2 uuid; bund_ss uuid; bund_def uuid; p uuid; r uuid; d uuid; res text := '';
        hex text := repeat('a',64);
BEGIN
  INSERT INTO users(email,password_hash,full_name) VALUES ('t'||gen_random_uuid()||'@example.test','x','T') RETURNING id INTO u;
  UPDATE publication_policy_bundles SET state='retired' WHERE state='active';
  INSERT INTO publication_policy_bundles(version,content_policy_version,screening_rules_version,eligibility_rules_version,parameters,parameters_digest,state,activated_at,activated_by,owner_approval_reference,counsel_review_reference)
    VALUES ('ss-test','c','s','e','{"requirePublishedProfile":false}',hex,'active',now(),u,'t','t') RETURNING id INTO bund_ss;
  FOR i IN 1..3 LOOP
    -- case 1: self-service bundle + active business + UNPUBLISHED profile ; case 2: same but business suspended ; case 3: default bundle + unpublished profile
    INSERT INTO businesses(name,slug,status) VALUES ('B'||i, 'b'||gen_random_uuid(), CASE WHEN i=2 THEN 'suspended' ELSE 'active' END) RETURNING id INTO b;
    INSERT INTO business_public_profiles(business_id,profile_handle) VALUES (b,substr(replace(gen_random_uuid()::text,'-',''),1,22));
    INSERT INTO network_posts(handle,author_user_id,business_id,content_class) VALUES (substr(replace(gen_random_uuid()::text,'-',''),1,22),u,b,'business') RETURNING id INTO p;
    INSERT INTO network_post_revisions(post_id,revision_no,body,content_locale,content_digest,created_by,status,submitted_at) VALUES (p,1,'hello','en',hex,u,'submitted',now()) RETURNING id INTO r;
    IF i=3 THEN
      INSERT INTO publication_policy_bundles(version,content_policy_version,screening_rules_version,eligibility_rules_version,parameters,parameters_digest,state,activated_at,activated_by,owner_approval_reference,counsel_review_reference)
        VALUES ('def-test','c','s','e','{}',hex,'draft',NULL,NULL,NULL,NULL) RETURNING id INTO bund_def;
      UPDATE publication_policy_bundles SET state='retired' WHERE id=bund_ss;
      UPDATE publication_policy_bundles SET state='active',activated_at=now(),activated_by=u,owner_approval_reference='t',counsel_review_reference='t' WHERE id=bund_def;
      bund_ss := bund_def;
    END IF;
    INSERT INTO community_publication_decisions(business_id,revision_id,content_digest,bundle_id,outcome,reasons,snapshot,snapshot_hash,decided_by,expires_at)
      VALUES (b,r,hex,bund_ss,'publish_direct','[]','{}',hex,u,now()+interval '5 minutes') RETURNING id INTO d;
    UPDATE network_post_revisions SET status='approved', decision_basis='direct_publication', publication_decision_id=d, decided_at=now() WHERE id=r;
    BEGIN
      UPDATE network_posts SET state='published', live_revision_id=r, published_at=now(), expires_at=now()+interval '30 days' WHERE id=p;
      res := res || 'case'||i||'=PUBLISHED ';
    EXCEPTION WHEN integrity_constraint_violation THEN res := res || 'case'||i||'=REFUSED('||SQLERRM||') ';
    END;
  END LOOP;
  RAISE NOTICE '%', res;
END $t$;
ROLLBACK;
