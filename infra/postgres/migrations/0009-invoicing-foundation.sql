-- Draft/issued sales invoices with immutable issued snapshots.
CREATE TABLE invoice_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  series_key varchar(16) NOT NULL,
  prefix varchar(16) NOT NULL DEFAULT 'INV',
  next_number bigint NOT NULL DEFAULT 1 CHECK (next_number > 0),
  number_padding smallint NOT NULL DEFAULT 6 CHECK (number_padding BETWEEN 3 AND 12),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,series_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  price_list_id uuid NOT NULL,
  invoice_number varchar(64),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')),
  currency char(3) NOT NULL DEFAULT 'INR',
  supplier_name text NOT NULL,
  supplier_gstin varchar(15),
  supplier_state_code varchar(2) NOT NULL CHECK (supplier_state_code ~ '^[0-9]{2}$'),
  customer_name text NOT NULL,
  customer_gstin varchar(15),
  customer_billing_address jsonb NOT NULL DEFAULT '{}'::jsonb,
  customer_billing_state_code varchar(2) NOT NULL CHECK (customer_billing_state_code ~ '^[0-9]{2}$'),
  place_of_supply_state_code varchar(2) NOT NULL CHECK (place_of_supply_state_code ~ '^[0-9]{2}$'),
  place_of_supply_basis text NOT NULL CHECK (place_of_supply_basis IN ('accountant_confirmed','merchant_confirmed')),
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  taxable_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (taxable_value >= 0),
  total_tax numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_tax >= 0),
  grand_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  rounding_adjustment numeric(14,2) NOT NULL DEFAULT 0,
  issued_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,invoice_number),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id),
  CHECK ((status = 'draft' AND invoice_number IS NULL AND issued_at IS NULL) OR
         (status IN ('issued','void') AND invoice_number IS NOT NULL AND issued_at IS NOT NULL))
);

CREATE TABLE invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  invoice_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  product_id uuid NOT NULL,
  variant_id uuid,
  product_name text NOT NULL,
  sku text,
  hsn_sac_code varchar(16),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  gross_amount numeric(14,2) NOT NULL CHECK (gross_amount >= 0),
  taxable_value numeric(14,2) NOT NULL CHECK (taxable_value >= 0),
  tax_type text NOT NULL CHECK (tax_type IN ('gst','exempt','non_gst')),
  gst_rate numeric(5,2) NOT NULL CHECK (gst_rate >= 0 AND gst_rate <= 100),
  cess_rate numeric(5,2) NOT NULL CHECK (cess_rate >= 0 AND cess_rate <= 100),
  cgst_amount numeric(14,2) NOT NULL DEFAULT 0,
  sgst_amount numeric(14,2) NOT NULL DEFAULT 0,
  igst_amount numeric(14,2) NOT NULL DEFAULT 0,
  cess_amount numeric(14,2) NOT NULL DEFAULT 0,
  total_tax numeric(14,2) NOT NULL DEFAULT 0,
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,invoice_id,line_number),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES invoices(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id)
);

CREATE TABLE invoice_tax_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  invoice_id uuid NOT NULL,
  component text NOT NULL CHECK (component IN ('cgst','sgst','igst','cess')),
  rate numeric(5,2) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  taxable_value numeric(14,2) NOT NULL CHECK (taxable_value >= 0),
  tax_amount numeric(14,2) NOT NULL CHECK (tax_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES invoices(tenant_id,id)
);

CREATE INDEX idx_invoices_tenant_outlet_created ON invoices(tenant_id,outlet_id,created_at DESC);
CREATE INDEX idx_invoice_items_invoice ON invoice_items(tenant_id,invoice_id,line_number);
CREATE INDEX idx_invoice_tax_lines_invoice ON invoice_tax_lines(tenant_id,invoice_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoice_series','invoices','invoice_items','invoice_tax_lines']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION prevent_issued_invoice_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
DECLARE parent_tenant uuid;
DECLARE parent_invoice uuid;
BEGIN
  IF TG_TABLE_NAME = 'invoices' THEN
    IF OLD.status IN ('issued','void') THEN
      RAISE EXCEPTION 'Issued or void invoices are immutable; use a credit note or void workflow';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    parent_tenant := OLD.tenant_id;
    parent_invoice := OLD.invoice_id;
  ELSE
    parent_tenant := NEW.tenant_id;
    parent_invoice := NEW.invoice_id;
  END IF;

  SELECT status INTO parent_status FROM invoices
   WHERE tenant_id = parent_tenant AND id = parent_invoice;
  IF parent_status IN ('issued','void') THEN
    RAISE EXCEPTION 'Issued or void invoice lines are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_invoice_immutable
BEFORE UPDATE OR DELETE ON invoices
FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation();
CREATE TRIGGER trg_invoice_item_immutable
BEFORE UPDATE OR DELETE ON invoice_items
FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation();
CREATE TRIGGER trg_invoice_tax_line_immutable
BEFORE UPDATE OR DELETE ON invoice_tax_lines
FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation();

INSERT INTO permissions(code,description) VALUES
 ('billing.invoices.create.tenant','Create tenant sales invoice drafts'),
 ('billing.invoices.issue.tenant','Issue tenant sales invoices')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r
CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('billing.invoices.create.tenant','billing.invoices.issue.tenant')
ON CONFLICT DO NOTHING;
