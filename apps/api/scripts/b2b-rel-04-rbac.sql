\set ON_ERROR_STOP on
-- A dedicated psql session uses temporary tables exclusively.
SET search_path = pg_temp, pg_catalog;
CREATE TEMP TABLE businesses (id integer PRIMARY KEY, status text, is_deleted boolean);
CREATE TEMP TABLE roles (id integer PRIMARY KEY, business_id integer, name text, is_system boolean, is_deleted boolean);
CREATE TEMP TABLE permissions (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, key text UNIQUE, description text, category text);
CREATE TEMP TABLE role_permissions (role_id integer REFERENCES roles, permission_id integer REFERENCES permissions, PRIMARY KEY(role_id,permission_id));
INSERT INTO businesses VALUES (1,'active',false),(2,'inactive',false),(3,'active',true);
INSERT INTO roles VALUES (1,1,'Owner',true,false),(2,1,'Admin',true,false),(3,1,'Manager',true,false),
 (4,1,'Staff',true,false),(5,1,'Cashier',true,false),(6,1,'Owner',false,false),(7,1,'Admin',true,true),
 (8,2,'Owner',true,false),(9,3,'Admin',true,false);
INSERT INTO permissions(key,description,category) VALUES ('existing','original description','existing category');
INSERT INTO role_permissions SELECT 3,id FROM permissions;
\ir ../../../docs/architecture/builds/TENTASHIP/RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql
CREATE TEMP TABLE first_permissions AS TABLE permissions;
CREATE TEMP TABLE first_grants AS TABLE role_permissions;
\ir ../../../docs/architecture/builds/TENTASHIP/RBAC_FIX_02_PROD_PERMISSION_RECONCILIATION.sql
DO $$
BEGIN
  IF (SELECT count(*) FROM permissions) <> 4 OR
     (SELECT count(*) FROM role_permissions) <> 7 OR
     (SELECT count(*) FROM role_permissions g JOIN permissions p ON p.id=g.permission_id
      WHERE g.role_id IN (1,2) AND p.key IN ('network:post','profile:edit','profile:submit')) <> 6 OR
     NOT EXISTS (SELECT FROM permissions p JOIN role_permissions g ON p.id=g.permission_id
       WHERE g.role_id=3 AND p.key='existing' AND p.description='original description' AND p.category='existing category') THEN
    RAISE EXCEPTION 'Unexpected permission or role assignment';
  END IF;
  IF EXISTS (TABLE first_permissions EXCEPT TABLE permissions) OR EXISTS (TABLE permissions EXCEPT TABLE first_permissions)
     OR EXISTS (TABLE first_grants EXCEPT TABLE role_permissions) OR EXISTS (TABLE role_permissions EXCEPT TABLE first_grants) THEN
    RAISE EXCEPTION 'Re-execution changed the catalogue or grants';
  END IF;
END $$;
