-- Exercise the issued-invoice snapshot triggers against real PostgreSQL rows.
BEGIN;
INSERT INTO organizations (id,tenant_id,name) VALUES
 ('10000000-0000-4000-8000-000000000201','10000000-0000-4000-8000-000000000001','Snapshot Test Org');
INSERT INTO outlets (id,tenant_id,organization_id,code,name,gst_state_code) VALUES
 ('10000000-0000-4000-8000-000000000202','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000201','SNAP','Snapshot Test Outlet','20');
INSERT INTO price_lists (id,tenant_id,name) VALUES
 ('10000000-0000-4000-8000-000000000203','10000000-0000-4000-8000-000000000001','Snapshot Test Prices');
INSERT INTO invoices (id,tenant_id,outlet_id,price_list_id,supplier_name,supplier_state_code,customer_name,customer_billing_state_code,place_of_supply_state_code,place_of_supply_basis,created_by)
VALUES ('10000000-0000-4000-8000-000000000204','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000202','10000000-0000-4000-8000-000000000203','Supplier','20','Customer','20','20','merchant_confirmed','10000000-0000-4000-8000-000000000101');
INSERT INTO invoice_items (id,tenant_id,invoice_id,line_number,product_id,product_name,quantity,unit_price,gross_amount,taxable_value,tax_type,gst_rate,cess_rate,line_total)
VALUES ('10000000-0000-4000-8000-000000000205','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000204',1,'10000000-0000-4000-8000-000000000011','Snapshot Product',1,100,100,100,'gst',5,0,105);
INSERT INTO invoice_tax_lines (id,tenant_id,invoice_id,component,rate,taxable_value,tax_amount)
VALUES ('10000000-0000-4000-8000-000000000206','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000204','cgst',2.5,100,2.5);
UPDATE invoices SET status='issued',invoice_number='SNAP-000001',issued_at=now() WHERE id='10000000-0000-4000-8000-000000000204';
DO $test$
DECLARE blocked boolean;
BEGIN
  blocked := false;
  BEGIN
    INSERT INTO invoice_items (tenant_id,invoice_id,line_number,product_id,product_name,quantity,unit_price,gross_amount,taxable_value,tax_type,gst_rate,cess_rate,line_total)
    VALUES ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000204',2,'10000000-0000-4000-8000-000000000011','Late item',1,10,10,10,'gst',5,0,10.5);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice item INSERT was not blocked'; END IF;
  blocked := false;
  BEGIN
    UPDATE invoice_items SET product_name='Tampered item' WHERE id='10000000-0000-4000-8000-000000000205';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice item UPDATE was not blocked'; END IF;
  blocked := false;
  BEGIN
    DELETE FROM invoice_items WHERE id='10000000-0000-4000-8000-000000000205';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice item DELETE was not blocked'; END IF;
  blocked := false;
  BEGIN
    INSERT INTO invoice_tax_lines (tenant_id,invoice_id,component,rate,taxable_value,tax_amount)
    VALUES ('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000204','sgst',2.5,100,2.5);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice tax-line INSERT was not blocked'; END IF;
  blocked := false;
  BEGIN
    UPDATE invoice_tax_lines SET tax_amount=9 WHERE id='10000000-0000-4000-8000-000000000206';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice tax-line UPDATE was not blocked'; END IF;
  blocked := false;
  BEGIN
    DELETE FROM invoice_tax_lines WHERE id='10000000-0000-4000-8000-000000000206';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Issued or void invoice snapshots are immutable%' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Issued invoice tax-line DELETE was not blocked'; END IF;
END $test$;
ROLLBACK;