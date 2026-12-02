-- Supplier returns (debit notes) are append-only compensating documents.
CREATE TABLE vendor_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  return_number bigint NOT NULL,
  credit_note_number text NOT NULL,
  return_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  subtotal numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  tax_total numeric(14,2) NOT NULL CHECK (tax_total >= 0),
  grand_total numeric(14,2) NOT NULL CHECK (grand_total >= 0),
  notes text,
  recorded_by uuid NOT NULL REFERENCES users(id),
  idempotency_key varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,return_number),
  UNIQUE (tenant_id,vendor_id,credit_note_number),
  UNIQUE (tenant_id,outlet_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id)
);
CREATE TABLE vendor_return_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  return_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  purchase_receipt_item_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid,
  product_name text NOT NULL,
  sku text,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  tax_rate numeric(6,3) NOT NULL CHECK (tax_rate BETWEEN 0 AND 100),
  taxable_amount numeric(14,2) NOT NULL CHECK (taxable_amount >= 0),
  tax_amount numeric(14,2) NOT NULL CHECK (tax_amount >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,return_id,line_number),
  FOREIGN KEY (tenant_id,return_id) REFERENCES vendor_returns(tenant_id,id),
  FOREIGN KEY (tenant_id,purchase_receipt_item_id) REFERENCES purchase_receipt_items(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id) REFERENCES product_variants(tenant_id,product_id,id)
);
CREATE INDEX idx_vendor_returns_outlet_date ON vendor_returns(tenant_id,outlet_id,return_date DESC);
CREATE INDEX idx_vendor_return_items_receipt_item ON vendor_return_items(tenant_id,purchase_receipt_item_id);
CREATE FUNCTION prevent_vendor_return_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status='posted' THEN RAISE EXCEPTION 'Supplier return must be posted only after its lines and ledger are recorded'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status='posted' THEN
    RAISE EXCEPTION 'Posted supplier returns are immutable; post a compensating document';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_vendor_return_immutable BEFORE INSERT OR UPDATE OR DELETE ON vendor_returns
FOR EACH ROW EXECUTE FUNCTION prevent_vendor_return_mutation();
CREATE FUNCTION prevent_vendor_return_item_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_id uuid; parent_tenant uuid;
BEGIN
  IF TG_OP='INSERT' THEN parent_id:=NEW.return_id; parent_tenant:=NEW.tenant_id;
  ELSE parent_id:=OLD.return_id; parent_tenant:=OLD.tenant_id; END IF;
  IF EXISTS (SELECT 1 FROM vendor_returns WHERE tenant_id=parent_tenant AND id=parent_id AND status='posted') THEN
    RAISE EXCEPTION 'Posted supplier return lines are immutable';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_vendor_return_item_immutable BEFORE INSERT OR UPDATE OR DELETE ON vendor_return_items
FOR EACH ROW EXECUTE FUNCTION prevent_vendor_return_item_mutation();
ALTER TABLE vendor_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_returns USING (tenant_id=app_current_tenant_id()) WITH CHECK (tenant_id=app_current_tenant_id());
ALTER TABLE vendor_return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_return_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_return_items USING (tenant_id=app_current_tenant_id()) WITH CHECK (tenant_id=app_current_tenant_id());
INSERT INTO permissions(code,description) VALUES
 ('purchases.return.outlet','Return received supplier goods and post supplier debit notes')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true AND p.code='purchases.return.outlet'
ON CONFLICT DO NOTHING;
