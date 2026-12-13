-- MEDIA-01-RBAC-01. Governed designation of the verified platform owner. NOT run by any deployment, migration or API call.
--
-- The platform owner is the single open row of platform_owner_designations. Only the database migrator can write it (the application runtime role is
-- SELECT-only), so no request, role, permission or environment value can create or transfer ownership. Run this ONLY on the Owner's explicit written
-- instruction for the named environment, by the migrator, after reading the account it will designate. Nothing designates an existing administrator
-- automatically.
--
--   psql "$MIGRATOR_URL" -v ON_ERROR_STOP=1 \
--        -v owner_email='<the owner account e-mail>' \
--        -v reference='<decision record or ticket, 8-200 characters>' \
--        -v confirm='DESIGNATE_PLATFORM_OWNER' \
--        -f designate-platform-owner.sql
--
-- To end a designation (ownership transfer step 1), the migrator sets ended_at and ended_reference on the open row, then runs this script for the new owner.
\set ON_ERROR_STOP on
\if :{?owner_email} \else \echo 'owner_email is required'; \quit \endif
\if :{?reference} \else \echo 'reference is required'; \quit \endif
\if :{?confirm} \else \echo 'confirm is required'; \quit \endif
SELECT (:'confirm' = 'DESIGNATE_PLATFORM_OWNER') AS confirmed \gset
\if :confirmed \else \echo 'Refused: confirm must be exactly DESIGNATE_PLATFORM_OWNER'; \quit \endif

BEGIN;
SELECT u.id, u.email, u.status, u.platform_role FROM users u WHERE u.email = lower(:'owner_email');
INSERT INTO platform_owner_designations (user_id, designation_reference)
SELECT u.id, :'reference' FROM users u WHERE u.email = lower(:'owner_email')
RETURNING id, user_id, designated_at;
-- The guard refuses an account that is not an active platform administrator, and a second open designation violates platform_owner_one_open_uq.
COMMIT;
