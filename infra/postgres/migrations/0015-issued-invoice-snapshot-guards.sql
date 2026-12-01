-- Prevent inserting, editing, deleting, or moving snapshot rows after invoice issue.
-- Lock the parent invoice so snapshot writes serialize with the issue transaction.
CREATE OR REPLACE FUNCTION guard_invoice_snapshot_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_status text;
DECLARE parent_tenant uuid;
DECLARE parent_invoice uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.tenant_id <> NEW.tenant_id OR OLD.invoice_id <> NEW.invoice_id) THEN
    RAISE EXCEPTION 'Invoice snapshot rows cannot be moved between invoices';
  END IF;

  IF TG_OP = 'DELETE' THEN
    parent_tenant := OLD.tenant_id;
    parent_invoice := OLD.invoice_id;
  ELSE
    parent_tenant := NEW.tenant_id;
    parent_invoice := NEW.invoice_id;
  END IF;

  SELECT status INTO parent_status
    FROM invoices
   WHERE tenant_id = parent_tenant AND id = parent_invoice
   FOR UPDATE;
  IF parent_status IN ('issued','void') THEN
    RAISE EXCEPTION 'Issued or void invoice snapshots are immutable';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_invoice_item_immutable ON invoice_items;
DROP TRIGGER IF EXISTS trg_invoice_tax_line_immutable ON invoice_tax_lines;
CREATE TRIGGER trg_invoice_item_immutable
BEFORE INSERT OR UPDATE OR DELETE ON invoice_items
FOR EACH ROW EXECUTE FUNCTION guard_invoice_snapshot_mutation();
CREATE TRIGGER trg_invoice_tax_line_immutable
BEFORE INSERT OR UPDATE OR DELETE ON invoice_tax_lines
FOR EACH ROW EXECUTE FUNCTION guard_invoice_snapshot_mutation();
