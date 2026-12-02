-- Purchase order headers and line snapshots with an explicit approval lifecycle.
CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  vendor_id uuid NOT NULL,
  po_number bigint NOT NULL,
  order_date date NOT NULL DEFAULT CURRENT_DATE,
  expected_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected','cancelled','closed')),
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  submitted_by uuid REFERENCES users(id),
  submitted_at timestamptz,
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  rejected_by uuid REFERENCES users(id),
  rejected_at timestamptz,
  rejection_reason text,
  idempotency_key varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,po_number),
  UNIQUE (tenant_id,outlet_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,vendor_id) REFERENCES vendors(tenant_id,id),
  CHECK ((status <> 'approved') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK ((status <> 'submitted') OR (submitted_by IS NOT NULL AND submitted_at IS NOT NULL))
);
CREATE TABLE purchase_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  purchase_order_id uuid NOT NULL,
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
  UNIQUE (tenant_id,purchase_order_id,line_number),
  FOREIGN KEY (tenant_id,purchase_order_id) REFERENCES purchase_orders(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id) REFERENCES product_variants(tenant_id,product_id,id)
);
CREATE INDEX idx_purchase_orders_outlet_date ON purchase_orders(tenant_id,outlet_id,order_date DESC);
CREATE INDEX idx_purchase_order_items_order ON purchase_order_items(tenant_id,purchase_order_id,line_number);

CREATE FUNCTION guard_purchase_order_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION 'Only draft purchase orders may be deleted'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status IN ('approved','closed','cancelled') THEN
    RAISE EXCEPTION 'Approved or terminal purchase orders are immutable';
  END IF;
  IF OLD.status='submitted' AND NEW.status NOT IN ('approved','rejected','cancelled') THEN
    RAISE EXCEPTION 'Submitted purchase orders require an approval decision';
  END IF;
  IF OLD.status='rejected' AND NEW.status NOT IN ('draft','submitted','cancelled') THEN
    RAISE EXCEPTION 'Rejected purchase orders must return to draft or be cancelled';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_purchase_order_lifecycle
  BEFORE UPDATE OR DELETE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION guard_purchase_order_lifecycle();

CREATE FUNCTION guard_purchase_order_item_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_status text; order_id uuid; order_tenant uuid;
BEGIN
  order_id := COALESCE(NEW.purchase_order_id,OLD.purchase_order_id);
  order_tenant := COALESCE(NEW.tenant_id,OLD.tenant_id);
  SELECT status INTO order_status FROM purchase_orders WHERE tenant_id=order_tenant AND id=order_id;
  IF order_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'Purchase order lines may only be changed while the order is draft';
  END IF;
  RETURN COALESCE(NEW,OLD);
END $$;
CREATE TRIGGER trg_purchase_order_item_lifecycle
  BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION guard_purchase_order_item_lifecycle();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['purchase_orders','purchase_order_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

INSERT INTO permissions(code,description) VALUES
 ('purchases.order.create.outlet','Create and edit draft purchase orders'),
 ('purchases.order.submit.outlet','Submit purchase orders for approval'),
 ('purchases.order.approve.tenant','Approve or reject submitted purchase orders')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('purchases.order.create.outlet','purchases.order.submit.outlet','purchases.order.approve.tenant')
ON CONFLICT DO NOTHING;
