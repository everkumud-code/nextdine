-- Cash register sessions and auditable cash movements.
CREATE TABLE cash_register_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  outlet_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_float numeric(14,2) NOT NULL CHECK (opening_float >= 0),
  expected_cash numeric(14,2) NOT NULL DEFAULT 0 CHECK (expected_cash >= 0),
  counted_cash numeric(14,2),
  variance numeric(14,2),
  opening_note text,
  closing_note text,
  opened_by uuid NOT NULL REFERENCES users(id),
  closed_by uuid REFERENCES users(id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE (tenant_id,id),
  FOREIGN KEY (tenant_id,outlet_id) REFERENCES outlets(tenant_id,id),
  CHECK ((status='open' AND closed_at IS NULL AND closed_by IS NULL AND counted_cash IS NULL AND variance IS NULL)
      OR (status='closed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL AND counted_cash IS NOT NULL AND variance IS NOT NULL))
);
CREATE UNIQUE INDEX uq_cash_register_one_open_per_outlet
  ON cash_register_sessions(tenant_id,outlet_id) WHERE status='open';
ALTER TABLE payments ADD COLUMN cash_register_session_id uuid;
ALTER TABLE payments ADD CONSTRAINT fk_payments_cash_register_session
  FOREIGN KEY (tenant_id,cash_register_session_id)
  REFERENCES cash_register_sessions(tenant_id,id);
CREATE INDEX idx_payments_cash_register_session
  ON payments(tenant_id,cash_register_session_id,recorded_at)
  WHERE cash_register_session_id IS NOT NULL;

CREATE TABLE cash_register_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  session_id uuid NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('cash_in','cash_out')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  reference text,
  recorded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id,session_id) REFERENCES cash_register_sessions(tenant_id,id)
);
CREATE INDEX idx_cash_register_movements_session
  ON cash_register_movements(tenant_id,session_id,created_at);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cash_register_sessions','cash_register_movements']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END LOOP;
END $$;
INSERT INTO permissions(code,description) VALUES
 ('cash_register.view.outlet','View cash register sessions for an assigned outlet'),
 ('cash_register.manage.outlet','Open, record movements and close cash register sessions')
ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(tenant_id,role_id,permission_code)
SELECT r.tenant_id,r.id,p.code
FROM roles r CROSS JOIN permissions p
WHERE r.code='owner' AND r.is_system=true
  AND p.code IN ('cash_register.view.outlet','cash_register.manage.outlet')
ON CONFLICT DO NOTHING;
