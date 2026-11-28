-- GST place-of-supply requires the supplier's registered state.
-- Outlet state overrides organization state for multi-state operations.
ALTER TABLE organizations
  ADD COLUMN gst_state_code varchar(2);
ALTER TABLE organizations
  ADD CONSTRAINT organizations_gst_state_code_format
  CHECK (gst_state_code IS NULL OR gst_state_code ~ '^[0-9]{2}$');

ALTER TABLE outlets
  ADD COLUMN gst_state_code varchar(2);
ALTER TABLE outlets
  ADD CONSTRAINT outlets_gst_state_code_format
  CHECK (gst_state_code IS NULL OR gst_state_code ~ '^[0-9]{2}$');

COMMENT ON COLUMN organizations.gst_state_code IS
  'Two-digit GST state code for the organization registration; configure before issuing GST invoices.';
COMMENT ON COLUMN outlets.gst_state_code IS
  'Two-digit GST state code for this outlet; overrides organization state when present.';
