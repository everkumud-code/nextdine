CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE tenants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE,
 legal_name text NOT NULL, display_name text NOT NULL,
 status text NOT NULL DEFAULT 'trial' CHECK(status IN ('trial','active','suspended','closed')),
 timezone text NOT NULL DEFAULT 'Asia/Kolkata', default_currency char(3) NOT NULL DEFAULT 'INR',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 name text NOT NULL, legal_name text, gstin text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id)
);
CREATE TABLE brands (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 organization_id uuid NOT NULL, name text NOT NULL, slug text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,id), UNIQUE(tenant_id,slug),
 FOREIGN KEY(tenant_id,organization_id) REFERENCES organizations(tenant_id,id)
);
CREATE TABLE outlets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 organization_id uuid NOT NULL, brand_id uuid, code text NOT NULL, name text NOT NULL,
 timezone text NOT NULL DEFAULT 'Asia/Kolkata', currency char(3) NOT NULL DEFAULT 'INR',
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,id), UNIQUE(tenant_id,code),
 FOREIGN KEY(tenant_id,organization_id) REFERENCES organizations(tenant_id,id),
 FOREIGN KEY(tenant_id,brand_id) REFERENCES brands(tenant_id,id)
);
CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email citext UNIQUE, phone text UNIQUE,
 password_hash text, full_name text NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked','pending')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(email IS NOT NULL OR phone IS NOT NULL)
);
CREATE TABLE tenant_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 user_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','active','suspended')),
 joined_at timestamptz, UNIQUE(tenant_id,id), UNIQUE(tenant_id,user_id)
);
CREATE TABLE roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id),
 code text NOT NULL, name text NOT NULL, is_system boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX uq_roles_tenant_code ON roles(tenant_id,code) NULLS NOT DISTINCT;
CREATE TABLE permissions(code text PRIMARY KEY, description text NOT NULL);
CREATE TABLE role_permissions(role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
 permission_code text NOT NULL REFERENCES permissions(code), PRIMARY KEY(role_id,permission_code));
CREATE TABLE membership_roles(membership_id uuid NOT NULL REFERENCES tenant_memberships(id) ON DELETE CASCADE,
 role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE, PRIMARY KEY(membership_id,role_id));
CREATE TABLE user_outlet_assignments (
 tenant_id uuid NOT NULL REFERENCES tenants(id), membership_id uuid NOT NULL, outlet_id uuid NOT NULL,
 PRIMARY KEY(membership_id,outlet_id),
 FOREIGN KEY(tenant_id,membership_id) REFERENCES tenant_memberships(tenant_id,id),
 FOREIGN KEY(tenant_id,outlet_id) REFERENCES outlets(tenant_id,id)
);
CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 actor_user_id uuid REFERENCES users(id), action text NOT NULL, resource_type text NOT NULL,
 resource_id uuid, request_id text, metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_memberships_user ON tenant_memberships(user_id,status);
CREATE INDEX idx_outlets_tenant_status ON outlets(tenant_id,status);
CREATE INDEX idx_audit_tenant_created ON audit_logs(tenant_id,created_at DESC);
