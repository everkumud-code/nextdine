-- Vendor master, goods-received purchase documents and append-only supplier ledger.
CREATE TABLE vendors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  name text NOT NULL,
  legal_name text,
  gstin varchar(15),
  phone text,
  email citext,
  contact_person text,
  billing_address jsonb NOT NULL DEFAULT '{}'::jsonb,
  payment_terms_days integer NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
  opening_balance numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  opening_balance_type text NOT NULL DEFAULT 'payable' CHECK (opening_balance_type IN ('payable','advance')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$')
);
CREATE UNIQUE INDEX uq_vendors_tenant_gstin ON vendors(tenant_id,gstin) WHERE gstin IS NOT NULL;
CREATE INDEX idx_vendors_tenant_name ON vendors(tenant_id,name);

CREATE TABLE purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  receipt_number bigint NOT NULL,
  supplier_invoice_number text NOT NULL,
  supplier_invoice_date date NOT NULL,
  received_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received','void')),
  subtotal numeric(14,2) NOT NULL CHECK (subtotal >= 0),
  tax_total numeric(14,2) NOT NULL CHECK (tax_total >= 0),
  grand_total numeric(14,2) NOT NULL CHECK (grand_total >= 0),
  notes text,
  received_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,receipt_number),
  UNIQUE (tenant_id,vendor_id,supplier_invoice_number),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id)
);
CREATE TABLE purchase_receipt_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  receipt_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  product_id uuid NOT NULL,
  variant_id uuid,
  product_name text NOT NULL,
  sku text,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(14,4) NOT NULL CHECK (unit_cost >= 0),
  tax_rate numeric(6,3) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
  taxable_amount numeric(14,2) NOT NULL CHECK (taxable_amount >= 0),
  tax_amount numeric(14,2) NOT NULL CHECK (tax_amount >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,receipt_id,line_number),
  FOREIGN KEY (tenant_id,receipt_id) REFERENCES purchase_receipts(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id)
);
CREATE TABLE vendor_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  vendor_id uuid NOT NULL,
  outlet_id uuid,
  entry_type text NOT NULL CHECK (entry_type IN ('opening_payable','opening_advance','purchase','payment','debit_note','credit_note')),
  reference_type text NOT NULL,
  reference_id uuid NOT NULL,
  debit_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
  credit_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
  description text NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  recorded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,vendor_id,idempotency_key),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  CHECK ((debit_amount > 0 AND credit_amount = 0) OR (credit_amount > 0 AND debit_amount = 0))
);
CREATE TABLE vendor_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  payment_number bigint NOT NULL,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  method text NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','cheque','other')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reference text,
  notes text,
  idempotency_key varchar(128) NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,payment_number),
  UNIQUE (tenant_id,vendor_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id)
);
CREATE INDEX idx_purchase_receipts_outlet_date ON purchase_receipts(tenant_id,outlet_id,received_date DESC);
CREATE INDEX idx_purchase_receipt_items_receipt ON purchase_receipt_items(tenant_id,receipt_id,line_number);
CREATE INDEX idx_vendor_ledger_vendor_date ON vendor_ledger_entries(tenant_id,vendor_id,created_at DESC);
CREATE INDEX idx_vendor_payments_vendor_date ON vendor_payments(tenant_id,vendor_id,payment_date DESC);

-- Ledger and received purchase snapshots are append-only.
CREATE FUNCTION prevent_vendor_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Vendor ledger entries are immutable; post a compensating entry';
END $$;
CREATE TRIGGER trg_vendor_ledger_immutable
  BEFORE UPDATE OR DELETE ON vendor_ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_vendor_ledger_mutation();
CREATE FUNCTION prevent_received_purchase_item_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM purchase_receipts r WHERE r.tenant_id=OLD.tenant_id AND r.id=OLD.receipt_id AND r.status='received') THEN
    RAISE EXCEPTION 'Received purchase items are immutable';
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER trg_purchase_receipt_items_immutable
  BEFORE UPDATE OR DELETE ON purchase_receipt_items
  FOR EACH ROW EXECUTE FUNCTION prevent_received_purchase_item_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vendors','purchase_receipts','purchase_receipt_items','vendor_ledger_entries','vendor_payments']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

INSERT INTO permissions(code,description) VALUES
 ('vendors.view.tenant','View supplier master and supplier balances'),
 ('vendors.manage.tenant','Create and update supplier master records'),
 ('purchases.view.outlet','View purchase receipts and supplier payments in assigned outlets'),
 ('purchases.receive.outlet','Receive supplier goods and post purchase documents'),
 ('vendors.pay.outlet','Record supplier payments in assigned outlets')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('vendors.view.tenant','vendors.manage.tenant','purchases.view.outlet','purchases.receive.outlet','vendors.pay.outlet')
ON CONFLICT DO NOTHING;
