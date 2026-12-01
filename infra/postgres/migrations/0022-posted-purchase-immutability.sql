-- Purchase documents remain editable only while draft; posted receipts and payments are immutable.
ALTER TABLE purchase_receipts DROP CONSTRAINT purchase_receipts_status_check;
ALTER TABLE purchase_receipts ADD CONSTRAINT purchase_receipts_status_check CHECK (status IN ('draft','received','void'));

CREATE FUNCTION prevent_posted_purchase_receipt_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='received' THEN
    RAISE EXCEPTION 'Posted purchase receipts are immutable; post a compensating document';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_purchase_receipt_immutable
  BEFORE UPDATE OR DELETE ON purchase_receipts
  FOR EACH ROW EXECUTE FUNCTION prevent_posted_purchase_receipt_mutation();

CREATE FUNCTION prevent_vendor_payment_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Vendor payment records are immutable; post a compensating ledger entry';
END $$;
CREATE TRIGGER trg_vendor_payment_immutable
  BEFORE UPDATE OR DELETE ON vendor_payments
  FOR EACH ROW EXECUTE FUNCTION prevent_vendor_payment_mutation();
