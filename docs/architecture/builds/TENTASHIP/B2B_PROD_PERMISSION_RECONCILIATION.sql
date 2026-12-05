-- B2B-PROD-REPAIR: NARROW production reconciliation of the three business B2B permissions. REVIEW ONLY. NOT EXECUTED against production.
-- Root cause: the production permission catalog (`permissions`) has no `b2b:*` rows (the permission seed was never run there; migrations do not insert
-- catalog rows), so NO role can hold `b2b:view`, the Business Network navigation entry is hidden and every /b2b route answers 403.
--
-- Scope (exactly): three catalog rows (b2b:view, b2b:manage, b2b:message) and their grant to the live SYSTEM roles named Owner, Admin and Manager of
-- ACTIVE businesses, mirroring DEFAULT_ROLES in apps/api/src/rbac/role-provisioning.service.ts. `b2b:moderate` is code-owned and platform-only (never a
-- business permission). Never touched: any other permission, Staff, Cashier, custom roles, deleted roles, inactive businesses, users, other grants.
-- It does NOT accept terms, create participation, verify a business or enable any flag. It does NOT use db:seed or db:backfill-role-permissions.
--
-- Usage (psql, production database owner, Owner authorization, after a Neon snapshot):
--   psql "$PRODUCTION_URL" -v ON_ERROR_STOP=1 -f B2B_PROD_PERMISSION_RECONCILIATION.sql
-- One transaction: any failed assertion rolls ALL of it back. Re-running is a no-op (idempotent).

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TEMP TABLE b2b_before ON COMMIT DROP AS
  SELECT (SELECT count(*) FROM permissions WHERE key NOT IN ('b2b:view','b2b:manage','b2b:message')) AS other_perms,
         (SELECT count(*) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key NOT IN ('b2b:view','b2b:manage','b2b:message')) AS other_grants,
         (SELECT count(*) FROM permissions) AS perms,
         (SELECT count(*) FROM role_permissions) AS grants;

DO $$
BEGIN
  IF to_regclass('public.b2b_participations') IS NULL OR to_regclass('public.b2b_terms_versions') IS NULL THEN
    RAISE EXCEPTION 'B2B precondition failed: the B2B schema is not applied';
  END IF;
END $$;

-- 1. Catalog rows (same key, description, category as apps/api/src/db/seed/permissions.seed.ts). Idempotent.
INSERT INTO permissions (key, description, category) VALUES
  ('b2b:view', 'View the business network, participation, requests and partnerships. Business-wide access only; never granted to cashier roles by default.', 'Business network'),
  ('b2b:manage', 'Manage business network participation and partnership requests. Business-wide access only; never granted to cashier roles.', 'Business network'),
  ('b2b:message', 'Read and send messages inside an active business partnership. Business-wide access only; never granted to cashier roles.', 'Business network')
ON CONFLICT (key) DO NOTHING;

-- 2. Grants: live SYSTEM Owner, Admin and Manager roles of ACTIVE businesses only. Idempotent.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN businesses b ON b.id = r.business_id AND b.status = 'active' AND NOT b.is_deleted
JOIN permissions p ON p.key IN ('b2b:view', 'b2b:manage', 'b2b:message')
WHERE r.is_system AND NOT r.is_deleted AND r.name IN ('Owner', 'Admin', 'Manager')
ON CONFLICT DO NOTHING;

-- Assertions (any failure rolls back everything).
DO $$
BEGIN
  IF (SELECT count(*) FROM permissions WHERE key IN ('b2b:view','b2b:manage','b2b:message')) <> 3 THEN RAISE EXCEPTION 'B2B assertion failed: the three catalog rows must exist exactly once'; END IF;
  IF EXISTS (SELECT 1 FROM permissions WHERE key = 'b2b:moderate') THEN RAISE EXCEPTION 'B2B assertion failed: b2b:moderate must stay platform-only'; END IF;
  IF EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id
             WHERE p.key IN ('b2b:view','b2b:manage','b2b:message')
               AND NOT (r.is_system AND NOT r.is_deleted AND r.name IN ('Owner','Admin','Manager'))) THEN
    RAISE EXCEPTION 'B2B assertion failed: a Staff, Cashier, custom or deleted role holds a B2B permission';
  END IF;
  IF (SELECT other_perms FROM b2b_before) <> (SELECT count(*) FROM permissions WHERE key NOT IN ('b2b:view','b2b:manage','b2b:message'))
     OR (SELECT other_grants FROM b2b_before) <> (SELECT count(*) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key NOT IN ('b2b:view','b2b:manage','b2b:message')) THEN
    RAISE EXCEPTION 'B2B assertion failed: an unrelated permission or grant changed';
  END IF;
END $$;

-- Evidence to record (counts and role names only).
SELECT (SELECT count(*) FROM permissions) - (SELECT perms FROM b2b_before) AS permissions_added,
       (SELECT count(*) FROM role_permissions) - (SELECT grants FROM b2b_before) AS grants_added;
SELECT r.name AS role, count(DISTINCT r.id) AS roles, count(*) FILTER (WHERE p.key LIKE 'b2b:%') AS b2b_grants
FROM roles r
LEFT JOIN role_permissions rp ON rp.role_id = r.id
LEFT JOIN permissions p ON p.id = rp.permission_id
WHERE r.is_system AND NOT r.is_deleted
GROUP BY r.name ORDER BY r.name;

COMMIT;
