-- Purchase receipt idempotency and a distinct inbound stock-ledger movement.
ALTER TABLE purchase_receipts ADD COLUMN idempotency_key varchar(128);
UPDATE purchase_receipts SET idempotency_key='legacy:'||id::text;
ALTER TABLE purchase_receipts ALTER COLUMN idempotency_key SET NOT NULL;
ALTER TABLE purchase_receipts ADD CONSTRAINT uq_purchase_receipts_idempotency UNIQUE (tenant_id,outlet_id,idempotency_key);
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_movement_type_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN ('opening','adjustment_in','adjustment_out','wastage','return_in','return_out','sale','purchase_in'));
