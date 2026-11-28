CREATE TABLE categories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 parent_id uuid, name text NOT NULL, sort_order integer NOT NULL DEFAULT 0,
 is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,parent_id) REFERENCES categories(tenant_id,id)
);
CREATE TABLE units (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 code text NOT NULL, name text NOT NULL, precision_scale smallint NOT NULL DEFAULT 3 CHECK(precision_scale BETWEEN 0 AND 6),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,code)
);
CREATE TABLE products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 category_id uuid, base_unit_id uuid, sku text, name text NOT NULL, description text,
 food_type text NOT NULL DEFAULT 'other' CHECK(food_type IN ('veg','non_veg','egg','other')),
 hsn_code text, is_inventory_tracked boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,category_id) REFERENCES categories(tenant_id,id),
 FOREIGN KEY(tenant_id,base_unit_id) REFERENCES units(tenant_id,id)
);
CREATE UNIQUE INDEX uq_products_tenant_sku ON products(tenant_id,sku) WHERE sku IS NOT NULL;
CREATE INDEX idx_products_tenant_name ON products(tenant_id,name);
CREATE TABLE product_variants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 product_id uuid NOT NULL, sku text, name text NOT NULL, portion_quantity numeric(14,4),
 is_active boolean NOT NULL DEFAULT true, UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES products(tenant_id,id)
);
CREATE TABLE price_lists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 name text NOT NULL, channel text NOT NULL DEFAULT 'pos', currency char(3) NOT NULL DEFAULT 'INR',
 is_active boolean NOT NULL DEFAULT true, UNIQUE(tenant_id,id)
);
CREATE TABLE product_prices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 price_list_id uuid NOT NULL, product_id uuid NOT NULL, variant_id uuid,
 amount numeric(14,2) NOT NULL CHECK(amount>=0), valid_from timestamptz NOT NULL DEFAULT now(),
 valid_to timestamptz, UNIQUE(tenant_id,id),
 FOREIGN KEY(tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id),
 FOREIGN KEY(tenant_id,product_id) REFERENCES products(tenant_id,id),
 FOREIGN KEY(tenant_id,variant_id) REFERENCES product_variants(tenant_id,id),
 CHECK(valid_to IS NULL OR valid_to>valid_from)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['categories','units','products','product_variants','price_lists','product_prices']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
 END LOOP;
END $$;
