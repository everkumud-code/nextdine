-- Link goods receipts to approved purchase-order lines and enforce tenant-safe references.
ALTER TABLE purchase_receipt_items ADD COLUMN purchase_order_item_id uuid;
ALTER TABLE purchase_receipt_items
  ADD CONSTRAINT fk_receipt_item_purchase_order_item
  FOREIGN KEY (tenant_id,purchase_order_item_id)
  REFERENCES purchase_order_items(tenant_id,id);
CREATE INDEX idx_receipt_items_purchase_order_item
  ON purchase_receipt_items(tenant_id,purchase_order_item_id)
  WHERE purchase_order_item_id IS NOT NULL;
