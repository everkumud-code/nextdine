-- Persist GST snapshots on POS orders and line items.
ALTER TABLE orders
  ADD COLUMN taxable_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (taxable_value >= 0),
  ADD COLUMN place_of_supply_state_code char(2),
  ADD COLUMN place_of_supply_basis text CHECK (place_of_supply_basis IN ('accountant_confirmed','merchant_confirmed'));

ALTER TABLE order_items
  ADD COLUMN hsn_sac_code varchar(16),
  ADD COLUMN taxable_value numeric(14,2) NOT NULL DEFAULT 0 CHECK (taxable_value >= 0),
  ADD COLUMN tax_type text NOT NULL DEFAULT 'non_gst' CHECK (tax_type IN ('gst','exempt','non_gst')),
  ADD COLUMN gst_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
  ADD COLUMN cess_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (cess_rate >= 0 AND cess_rate <= 100),
  ADD COLUMN cgst_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (cgst_amount >= 0),
  ADD COLUMN sgst_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (sgst_amount >= 0),
  ADD COLUMN igst_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (igst_amount >= 0),
  ADD COLUMN cess_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (cess_amount >= 0),
  ADD COLUMN total_tax numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_tax >= 0);

CREATE TABLE order_tax_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  order_id uuid NOT NULL,
  component text NOT NULL CHECK (component IN ('cgst','sgst','igst','cess')),
  rate numeric(5,2) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  taxable_value numeric(14,2) NOT NULL CHECK (taxable_value >= 0),
  tax_amount numeric(14,2) NOT NULL CHECK (tax_amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id)
);
CREATE INDEX idx_order_tax_lines_order ON order_tax_lines(tenant_id,order_id,component,rate);
ALTER TABLE order_tax_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_tax_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_tax_lines
  USING (tenant_id = app_current_tenant_id())
  WITH CHECK (tenant_id = app_current_tenant_id());
