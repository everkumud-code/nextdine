-- Barcode lifecycle and validity-safe product pricing.
ALTER TABLE product_barcodes
  ADD COLUMN is_active boolean NOT NULL DEFAULT true;

DROP INDEX IF EXISTS uq_product_barcodes_primary_per_product;
CREATE UNIQUE INDEX uq_product_barcodes_primary_per_product
  ON product_barcodes(tenant_id, product_id)
  WHERE is_primary = true AND is_active = true;

CREATE INDEX idx_product_barcodes_active_lookup
  ON product_barcodes(tenant_id, barcode)
  WHERE is_active = true;

COMMENT ON COLUMN product_barcodes.is_active IS
  'Soft lifecycle flag; historical barcode references remain available for audit.';
