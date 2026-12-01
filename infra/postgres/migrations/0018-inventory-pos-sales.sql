-- Distinguish POS sale depletion from manual stock adjustments in the append-only ledger.
ALTER TABLE inventory_movements DROP CONSTRAINT inventory_movements_movement_type_check;
ALTER TABLE inventory_movements ADD CONSTRAINT inventory_movements_movement_type_check
  CHECK (movement_type IN ('opening','adjustment_in','adjustment_out','wastage','return_in','return_out','sale'));
