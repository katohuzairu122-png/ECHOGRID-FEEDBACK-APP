-- B2B-REL-03: READ-ONLY RBAC-FIX-02 production preflight.
-- Safe to execute as a SELECT on the authorized target database; does not grant or mutate.
-- Review target environment identity separately before executing the existing
-- RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql under explicit Owner approval.
WITH targets(key) AS (
  VALUES ('network:post'), ('profile:edit'), ('profile:submit')
), eligible AS (
  SELECT r.id, r.name
  FROM roles r JOIN businesses b ON b.id = r.business_id
  WHERE r.is_system AND NOT r.is_deleted
    AND r.name IN ('Owner', 'Admin')
    AND b.status = 'active' AND NOT b.is_deleted
), target_grants AS (
  SELECT rp.role_id, p.key
  FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id
  WHERE p.key IN (SELECT key FROM targets)
), excluded_grants AS (
  SELECT count(*) AS n FROM target_grants g
  LEFT JOIN eligible e ON e.id = g.role_id
  WHERE e.id IS NULL
), b2b_excluded AS (
  SELECT count(*) AS n FROM role_permissions rp
  JOIN permissions p ON p.id = rp.permission_id
  JOIN roles r ON r.id = rp.role_id
  LEFT JOIN businesses b ON b.id = r.business_id
  WHERE p.key IN ('b2b:view','b2b:manage','b2b:message')
    AND NOT (r.is_system AND NOT r.is_deleted
             AND r.name IN ('Owner','Admin','Manager')
             AND b.status='active' AND NOT b.is_deleted)
)
SELECT
  (SELECT count(*) FROM permissions) AS current_permissions,
  (SELECT count(*) FROM role_permissions) AS current_grants,
  (SELECT count(*) FROM targets t JOIN permissions p ON p.key=t.key) AS existing_target_permissions,
  (SELECT count(*) FROM eligible) AS eligible_roles,
  (SELECT count(*) FROM target_grants) AS existing_target_grants,
  (SELECT count(*) FROM targets t CROSS JOIN eligible e
     WHERE NOT EXISTS (SELECT 1 FROM target_grants g WHERE g.key=t.key AND g.role_id=e.id)) AS missing_eligible_grants,
  (SELECT n FROM excluded_grants) AS unauthorized_target_grants,
  (SELECT n FROM b2b_excluded) AS unauthorized_b2b_grants,
  (SELECT count(*) FROM permissions WHERE key IN ('profile:moderate','b2b:moderate','network:moderate')) AS platform_only_keys_in_business_catalog;
