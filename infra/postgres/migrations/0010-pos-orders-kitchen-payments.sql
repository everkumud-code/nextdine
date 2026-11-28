-- POS orders, kitchen tickets and payment records.
CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  price_list_id uuid NOT NULL,
  order_number bigint NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  order_type text NOT NULL CHECK (order_type IN ('dine_in','takeaway','delivery')),
  status text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed','preparing','ready','served','completed','cancelled')),
  table_label text,
  customer_name text,
  customer_phone text,
  currency char(3) NOT NULL DEFAULT 'INR',
  subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  discount_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  grand_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  notes text,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,order_number),
  UNIQUE (tenant_id,outlet_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id)
);

CREATE TABLE order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  order_id uuid NOT NULL,
  line_number integer NOT NULL CHECK (line_number > 0),
  product_id uuid NOT NULL,
  variant_id uuid,
  product_name text NOT NULL,
  sku text,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,order_id,line_number),
  FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id) REFERENCES products(tenant_id,id),
  FOREIGN KEY (tenant_id,product_id,variant_id)
    REFERENCES product_variants(tenant_id,product_id,id)
);

CREATE TABLE kitchen_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  order_id uuid NOT NULL,
  ticket_number bigint NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','preparing','ready','served','cancelled')),
  station text NOT NULL DEFAULT 'main',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,ticket_number),
  UNIQUE (tenant_id,order_id),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id)
);

CREATE TABLE kitchen_ticket_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  ticket_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  product_name text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  notes text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','preparing','ready','served','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,ticket_id) REFERENCES kitchen_tickets(tenant_id,id),
  FOREIGN KEY (tenant_id,order_item_id) REFERENCES order_items(tenant_id,id)
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  order_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash','upi','card','bank_transfer','other')),
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded','pending_verification','failed','refunded')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'INR',
  reference text,
  idempotency_key varchar(128) NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id,id),
  UNIQUE (tenant_id,outlet_id,idempotency_key),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  FOREIGN KEY (tenant_id,order_id) REFERENCES orders(tenant_id,id)
);

CREATE INDEX idx_orders_outlet_status_created ON orders(tenant_id,outlet_id,status,created_at DESC);
CREATE INDEX idx_order_items_order ON order_items(tenant_id,order_id,line_number);
CREATE INDEX idx_kitchen_tickets_queue ON kitchen_tickets(tenant_id,outlet_id,status,created_at);
CREATE INDEX idx_payments_order ON payments(tenant_id,order_id,recorded_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['orders','order_items','kitchen_tickets','kitchen_ticket_items','payments']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;

INSERT INTO permissions(code,description) VALUES
 ('orders.create.outlet','Create POS orders in assigned outlets'),
 ('orders.view.assigned_outlets','View orders in assigned outlets'),
 ('orders.update.assigned_outlets','Update order and kitchen ticket status'),
 ('payments.record.outlet','Record a payment against an outlet order'),
 ('kitchen.view.outlet','View kitchen tickets for an outlet'),
 ('kitchen.update.outlet','Update kitchen ticket status')
ON CONFLICT(code) DO NOTHING;

INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN (
    'orders.create.outlet','orders.view.assigned_outlets','orders.update.assigned_outlets',
    'payments.record.outlet','kitchen.view.outlet','kitchen.update.outlet'
  )
ON CONFLICT DO NOTHING;
