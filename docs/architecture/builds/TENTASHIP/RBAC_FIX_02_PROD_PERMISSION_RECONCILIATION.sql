-- RBAC-FIX-02: NARROW production reconciliation of three business permissions: network:post, profile:edit, profile:submit.
-- REVIEW ONLY until executed under the Owner's authorization. Not executed by this commit.
--
-- Root cause: like the b2b:* keys (repaired 2026-12-05 by B2B_PROD_PERMISSION_RECONCILIATION.sql), these three keys have no row in the production
-- `permissions` catalog (the permission seed was never run there; migrations do not insert catalog rows), so no role can hold them and the business profile,
-- verification submission and Community post authoring routes answer 403.
--
-- Approved assignment (mirrors DEFAULT_ROLES in apps/api/src/rbac/role-provisioning.service.ts and the route contracts): the live SYSTEM roles named Owner and
-- Admin of ACTIVE businesses. NOT Manager, Staff, Cashier, custom roles or deleted roles (network:post is documented "never to Manager or cashiers unless the
-- Owner grants it"). Platform-only keys (profile:moderate, b2b:moderate) are code-owned and never business permissions.
--
-- Never touched: any other permission, any other grant, users, businesses, subscriptions, flags. It does NOT use db:seed or db:backfill-role-permissions.
-- Expected production effect (read-only dry run 2026-12-05): +3 catalog rows, +18 grants (6 eligible roles x 3).
--
-- Usage (psql, production database owner, Owner authorization, after a fresh Neon snapshot and a read-only dry run):
--   psql "$PRODUCTION_URL" -v ON_ERROR_STOP=1 -f RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql
-- One transaction: any failed assertion rolls ALL of it back. Re-running is a no-op (idempotent).

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TEMP TABLE rbac2_before ON COMMIT DROP AS
  SELECT (SELECT count(*) FROM permissions WHERE key NOT IN ('network:post','profile:edit','profile:submit')) AS other_perms,
         (SELECT count(*) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key NOT IN ('network:post','profile:edit','profile:submit')) AS other_grants,
         (SELECT count(*) FROM permissions) AS perms,
         (SELECT count(*) FROM role_permissions) AS grants;

-- 1. Catalog rows (same key, description, category as apps/api/src/db/seed/permissions.seed.ts). Idempotent.
INSERT INTO permissions (key, description, category) VALUES
  ('profile:edit', 'Edit the draft of the business public profile. Business-wide access only; never publishes anything.', 'Business profile'),
  ('profile:submit', 'Submit the business public profile for platform review and withdraw or re-publish an approved profile. Business-wide access only.', 'Business profile'),
  ('network:post', 'Draft, submit and withdraw business posts for the Community feed and view their moderation status. Business-wide access only; granted to Owner and Admin by default, never to Manager or cashiers unless the Owner grants it.', 'Community publishing')
ON CONFLICT (key) DO NOTHING;

-- 2. Grants: live SYSTEM Owner and Admin roles of ACTIVE businesses only. Idempotent.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN businesses b ON b.id = r.business_id AND b.status = 'active' AND NOT b.is_deleted
JOIN permissions p ON p.key IN ('network:post', 'profile:edit', 'profile:submit')
WHERE r.is_system AND NOT r.is_deleted AND r.name IN ('Owner', 'Admin')
ON CONFLICT DO NOTHING;

-- Assertions (any failure rolls back everything).
DO $$
BEGIN
  IF (SELECT count(*) FROM permissions WHERE key IN ('network:post','profile:edit','profile:submit')) <> 3 THEN RAISE EXCEPTION 'RBAC2 assertion failed: the three catalog rows must exist exactly once'; END IF;
  IF EXISTS (SELECT 1 FROM permissions WHERE key IN ('profile:moderate','b2b:moderate','network:moderate')) THEN RAISE EXCEPTION 'RBAC2 assertion failed: a platform-only permission exists in the business catalog'; END IF;
  IF EXISTS (SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id
             WHERE p.key IN ('network:post','profile:edit','profile:submit')
               AND NOT (r.is_system AND NOT r.is_deleted AND r.name IN ('Owner','Admin'))) THEN
    RAISE EXCEPTION 'RBAC2 assertion failed: a Manager, Staff, Cashier, custom or deleted role holds one of the three permissions';
  END IF;
  IF (SELECT other_perms FROM rbac2_before) <> (SELECT count(*) FROM permissions WHERE key NOT IN ('network:post','profile:edit','profile:submit'))
     OR (SELECT other_grants FROM rbac2_before) <> (SELECT count(*) FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE p.key NOT IN ('network:post','profile:edit','profile:submit')) THEN
    RAISE EXCEPTION 'RBAC2 assertion failed: an unrelated permission or grant changed';
  END IF;
END $$;

-- Evidence to record (counts and role names only).
SELECT (SELECT count(*) FROM permissions) - (SELECT perms FROM rbac2_before) AS permissions_added,
       (SELECT count(*) FROM role_permissions) - (SELECT grants FROM rbac2_before) AS grants_added;
SELECT r.name AS role, count(DISTINCT r.id) AS roles,
       count(*) FILTER (WHERE p.key IN ('network:post','profile:edit','profile:submit')) AS granted_of_the_three
FROM roles r
LEFT JOIN role_permissions rp ON rp.role_id = r.id
LEFT JOIN permissions p ON p.id = rp.permission_id
WHERE r.is_system AND NOT r.is_deleted
GROUP BY r.name ORDER BY r.name;

COMMIT;
