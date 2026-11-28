-- Product master enhancements: pack sizing, barcode registry, outlet price lists and discounts.
ALTER TABLE product_variants
  ADD COLUMN pack_quantity numeric(14,4),
  ADD COLUMN pack_unit_id uuid,
  ADD CONSTRAINT ck_variant_pack_quantity CHECK (pack_quantity IS NULL OR pack_quantity > 0),
  ADD CONSTRAINT fk_variant_pack_unit FOREIGN KEY (tenant_id,pack_unit_id) REFERENCES units(tenant_id,id),
  ADD CONSTRAINT uq_variant_tenant_product_id UNIQUE (tenant_id,product_id,id);

-- A price must never reference a variant belonging to a different product.
ALTER TABLE product_prices DROP CONSTRAINT product_prices_tenant_id_variant_id_fkey;
ALTER TABLE product_prices
  ADD CONSTRAINT fk_product_prices_variant_product
  FOREIGN KEY (tenant_id,product_id,variant_id)
  REFERENCES product_variants(tenant_id,product_id,id);

CREATE UNIQUE INDEX uq_product_variants_tenant_sku ON product_variants(tenant_id,sku) WHERE sku IS NOT NULL;

CREATE TABLE product_barcodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  product_id uuid NOT NULL,
  variant_id uuid,
  barcode varchar(128) NOT NULL,
  symbology text NOT NULL DEFAULT 'code128',
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,barcode),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id),
  CHECK (length(trim(barcode)) > 0)
);

CREATE TABLE outlet_price_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  price_list_id uuid NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,price_list_id),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id)
);
CREATE UNIQUE INDEX uq_outlet_default_price_list
  ON outlet_price_lists(tenant_id,outlet_id) WHERE is_default = true;

CREATE TABLE product_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  price_list_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid,
  discount_type text NOT NULL CHECK (discount_type IN ('percentage','fixed')),
  discount_value numeric(14,2) NOT NULL CHECK (discount_value > 0),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_to timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id),
  CHECK (valid_to IS NULL OR valid_to > valid_from),
  CHECK (discount_type <> 'percentage' OR discount_value <= 100)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['product_barcodes','outlet_price_lists','product_discounts']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

INSERT INTO permissions(code,description) VALUES
 ('catalog.categories.manage.tenant','Manage tenant product categories'),
 ('catalog.units.manage.tenant','Manage tenant measurement units'),
 ('catalog.variants.manage.tenant','Manage tenant product variants')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r
CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('catalog.categories.manage.tenant','catalog.units.manage.tenant','catalog.variants.manage.tenant')
ON CONFLICT DO NOTHING;

INSERT INTO permissions(code,description) VALUES
 ('catalog.barcodes.manage.tenant','Manage tenant product barcodes'),
 ('catalog.pricing.manage.tenant','Manage tenant price lists and discounts')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r
CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('catalog.barcodes.manage.tenant','catalog.pricing.manage.tenant')
ON CONFLICT DO NOTHING;
