-- Make the receipt-item guard return the correct trigger row explicitly.
CREATE OR REPLACE FUNCTION prevent_received_purchase_item_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM purchase_receipts r
    WHERE r.tenant_id=OLD.tenant_id AND r.id=OLD.receipt_id AND r.status='received'
  ) THEN
    RAISE EXCEPTION 'Received purchase items are immutable';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
