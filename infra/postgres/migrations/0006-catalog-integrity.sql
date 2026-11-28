-- Enforce at most one primary barcode per product within a tenant.
-- Keep the oldest primary entry if legacy data contains duplicates.
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY tenant_id, product_id
           ORDER BY created_at, id
         ) AS position
  FROM product_barcodes
  WHERE is_primary = true
)
UPDATE product_barcodes b
SET is_primary = false
FROM ranked r
WHERE b.id = r.id
  AND r.position > 1;

CREATE UNIQUE INDEX uq_product_barcodes_primary_per_product
  ON product_barcodes(tenant_id, product_id)
  WHERE is_primary = true;

COMMENT ON INDEX uq_product_barcodes_primary_per_product IS
  'At most one primary barcode per product per tenant; variants share the product primary designation.';
