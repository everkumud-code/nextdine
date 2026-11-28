CREATE OR REPLACE FUNCTION app_current_tenant_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.tenant_id',true),'')::uuid $$;

CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.user_id',true),'')::uuid $$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['organizations','brands','outlets','tenant_memberships','audit_logs','user_outlet_assignments']
 LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  IF t = 'tenant_memberships' THEN
   EXECUTE format('CREATE POLICY tenant_or_self_membership ON %I USING (tenant_id = app_current_tenant_id() OR user_id = app_current_user_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  ELSE
   EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_current_tenant_id()) WITH CHECK (tenant_id = app_current_tenant_id())',t);
  END IF;
 END LOOP;
END $$;
