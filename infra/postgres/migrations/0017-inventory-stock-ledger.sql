-- Outlet-level stock balances and immutable inventory movement ledger.
CREATE TABLE inventory_stock_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid,
  quantity_on_hand numeric(14,4) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE NULLS NOT DISTINCT (tenant_id,outlet_id,product_id,variant_id),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id)
);

CREATE TABLE inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  product_id uuid NOT NULL,
  variant_id uuid,
  movement_type text NOT NULL CHECK (movement_type IN (
    'opening','adjustment_in','adjustment_out','wastage','return_in','return_out'
  )),
  quantity_delta numeric(14,4) NOT NULL CHECK (quantity_delta <> 0),
  quantity_after numeric(14,4) NOT NULL CHECK (quantity_after >= 0),
  unit_cost numeric(14,4) CHECK (unit_cost IS NULL OR unit_cost >= 0),
  reason text NOT NULL,
  reference text,
  idempotency_key varchar(128) NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id)
);
CREATE INDEX idx_inventory_movements_stock
  ON inventory_movements(tenant_id,outlet_id,product_id,variant_id,created_at DESC);
CREATE INDEX idx_inventory_stock_outlet
  ON inventory_stock_balances(tenant_id,outlet_id,product_id);

-- Stock ledger is append-only; corrections must be new compensating movements.
CREATE FUNCTION prevent_inventory_movement_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Inventory movements are immutable; create a compensating movement';
END $$;
CREATE TRIGGER trg_inventory_movements_immutable
  BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION prevent_inventory_movement_mutation();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['inventory_stock_balances','inventory_movements']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

INSERT INTO permissions(code,description) VALUES
 ('inventory.view.outlet','View stock balances and inventory movement history for an assigned outlet'),
 ('inventory.adjust.outlet','Record authorized stock opening and adjustment movements for an assigned outlet')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('inventory.view.outlet','inventory.adjust.outlet')
ON CONFLICT DO NOTHING;
