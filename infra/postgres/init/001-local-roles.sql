-- Local development bootstrap only. Replace credentials in every shared environment.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='nextdine_runtime') THEN
  CREATE ROLE nextdine_runtime LOGIN PASSWORD 'replace-me-runtime' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='nextdine_migrator') THEN
  CREATE ROLE nextdine_migrator LOGIN PASSWORD 'replace-me-migrator' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
 END IF;
END $$;
GRANT CONNECT ON DATABASE nextdine TO nextdine_runtime,nextdine_migrator;
GRANT USAGE,CREATE ON SCHEMA public TO nextdine_migrator;
GRANT USAGE ON SCHEMA public TO nextdine_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE nextdine_migrator IN SCHEMA public
 GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES ON TABLES TO nextdine_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE nextdine_migrator IN SCHEMA public
 GRANT USAGE,SELECT,UPDATE ON SEQUENCES TO nextdine_runtime;
