-- Restrict refresh-session access to a supplied high-entropy token hash.
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;

CREATE POLICY auth_sessions_insert_own_context ON auth_sessions
  FOR INSERT
  WITH CHECK (user_id = app_current_user_id() AND tenant_id = app_current_tenant_id());

CREATE POLICY auth_sessions_select_by_refresh_hash ON auth_sessions
  FOR SELECT
  USING (refresh_token_hash = NULLIF(current_setting('app.refresh_token_hash', true), ''));

CREATE POLICY auth_sessions_revoke_by_refresh_hash ON auth_sessions
  FOR UPDATE
  USING (refresh_token_hash = NULLIF(current_setting('app.refresh_token_hash', true), ''))
  WITH CHECK (refresh_token_hash = NULLIF(current_setting('app.refresh_token_hash', true), ''));

REVOKE DELETE ON auth_sessions FROM PUBLIC;