-- Tenant-owned GST/tax profiles. Rates are configurable per merchant and are not hard-coded.
CREATE TABLE tax_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name varchar(120) NOT NULL,
  tax_type text NOT NULL DEFAULT 'gst'
    CHECK (tax_type IN ('gst','exempt','non_gst')),
  gst_rate numeric(5,2) NOT NULL DEFAULT 0
    CHECK (gst_rate >= 0 AND gst_rate <= 100),
  cess_rate numeric(5,2) NOT NULL DEFAULT 0
    CHECK (cess_rate >= 0 AND cess_rate <= 100),
  hsn_sac_code varchar(16),
  is_tax_inclusive boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,name),
  CHECK (tax_type = 'gst' OR (gst_rate = 0 AND cess_rate = 0))
);

ALTER TABLE products
  ADD COLUMN tax_profile_id uuid;
ALTER TABLE products
  ADD CONSTRAINT fk_products_tax_profile
  FOREIGN KEY (tenant_id,tax_profile_id)
  REFERENCES tax_profiles(tenant_id,id);

ALTER TABLE product_variants
  ADD COLUMN tax_profile_id uuid;
ALTER TABLE product_variants
  ADD CONSTRAINT fk_product_variants_tax_profile
  FOREIGN KEY (tenant_id,tax_profile_id)
  REFERENCES tax_profiles(tenant_id,id);

ALTER TABLE tax_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tax_profiles
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());

INSERT INTO permissions(code,description) VALUES
 ('catalog.tax.manage.tenant','Manage tenant GST and tax profiles')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,'catalog.tax.manage.tenant'
FROM roles r
WHERE r.code='owner' AND r.is_system=true
ON CONFLICT DO NOTHING;
