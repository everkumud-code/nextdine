CREATE TABLE auth_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id),
 tenant_id uuid NOT NULL REFERENCES tenants(id),
 membership_id uuid NOT NULL,
 refresh_token_hash char(64) NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (tenant_id,membership_id) REFERENCES tenant_memberships(tenant_id,id)
);
CREATE INDEX idx_auth_sessions_user ON auth_sessions(user_id,created_at DESC);
CREATE INDEX idx_auth_sessions_tenant ON auth_sessions(tenant_id,created_at DESC);

ALTER TABLE roles ADD CONSTRAINT uq_roles_tenant_id UNIQUE(tenant_id,id);
ALTER TABLE membership_roles ADD COLUMN tenant_id uuid;
UPDATE membership_roles mr SET tenant_id = tm.tenant_id
FROM tenant_memberships tm WHERE tm.id = mr.membership_id;
ALTER TABLE membership_roles ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE membership_roles DROP CONSTRAINT membership_roles_membership_id_fkey;
ALTER TABLE membership_roles DROP CONSTRAINT membership_roles_role_id_fkey;
ALTER TABLE membership_roles
 ADD CONSTRAINT fk_membership_roles_membership FOREIGN KEY(tenant_id,membership_id) REFERENCES tenant_memberships(tenant_id,id) ON DELETE CASCADE,
 ADD CONSTRAINT fk_membership_roles_role FOREIGN KEY(tenant_id,role_id) REFERENCES roles(tenant_id,id) ON DELETE CASCADE;

ALTER TABLE role_permissions ADD COLUMN tenant_id uuid;
UPDATE role_permissions rp SET tenant_id = r.tenant_id FROM roles r WHERE r.id = rp.role_id;
ALTER TABLE role_permissions ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE role_permissions DROP CONSTRAINT role_permissions_role_id_fkey;
ALTER TABLE role_permissions
 ADD CONSTRAINT fk_role_permissions_role FOREIGN KEY(tenant_id,role_id) REFERENCES roles(tenant_id,id) ON DELETE CASCADE;

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_roles_only ON roles USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());

ALTER TABLE membership_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_membership_roles_only ON membership_roles USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_role_permissions_only ON role_permissions USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id());

-- auth_sessions is intentionally looked up by a high-entropy SHA-256 refresh-token
-- hash before the API can know the user's tenant context. Never expose this table
-- through tenant-facing repository methods or admin/reporting endpoints.

INSERT INTO permissions(code,description) VALUES
 ('tenant.view.self','View own tenant'),
 ('tenant.update.self','Update own tenant settings'),
 ('outlets.view.tenant','View tenant outlets'),
 ('outlets.create.tenant','Create tenant outlets'),
 ('outlets.update.tenant','Update tenant outlets'),
 ('users.membership.manage.tenant','Invite and manage tenant users'),
 ('roles.manage.tenant','Manage tenant roles'),
 ('catalog.products.view.tenant','View tenant product catalogue'),
 ('catalog.products.create.tenant','Create tenant products'),
 ('catalog.products.update.tenant','Update tenant products'),
 ('orders.view.assigned_outlets','View orders for assigned outlets'),
 ('pos.checkout.outlet','Complete POS checkout'),
 ('pos.invoice.refund.outlet','Refund invoices'),
 ('reports.view.assigned_outlets','View assigned outlet reports')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
ON CONFLICT DO NOTHING;
