-- Preserve catalogue list price and applied discount on every POS order line.
ALTER TABLE order_items
  ADD COLUMN list_unit_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (list_unit_price >= 0),
  ADD COLUMN discount_type text CHECK (discount_type IN ('percentage','fixed')),
  ADD COLUMN discount_value numeric(14,2) CHECK (discount_value IS NULL OR discount_value > 0),
  ADD COLUMN discount_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0);

-- Backfill historical rows as undiscounted lines at their recorded unit price.
UPDATE order_items SET list_unit_price=unit_price WHERE list_unit_price=0 AND unit_price>0;

CREATE INDEX idx_order_items_discount_snapshot
  ON order_items(tenant_id,order_id) WHERE discount_amount > 0;