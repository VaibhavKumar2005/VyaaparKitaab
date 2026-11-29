-- =============================================================================
-- VyaparKitaab Non-Superuser Application Database Role (FORCE RLS Enforced)
-- =============================================================================
-- PostgreSQL superusers (and roles with BYPASSRLS) bypass Row-Level Security
-- even when FORCE ROW LEVEL SECURITY is enabled. Run this idempotent script as
-- a database administrator before deploying with live user traffic, set a strong
-- password on `vyaapar_app`, and point `DATABASE_URL` to `vyaapar_app`:
--
--   Run once in production:
--     ALTER ROLE vyaapar_app WITH PASSWORD '<strong-secret>';
--
--   Example DATABASE_URL:
--     postgresql://vyaapar_app:<strong-secret>@<host>:5432/vyaapardb
-- =============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'vyaapar_app') THEN
        CREATE ROLE vyaapar_app
            WITH LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOBYPASSRLS;
    ELSE
        ALTER ROLE vyaapar_app
            WITH LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOBYPASSRLS;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO vyaapar_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vyaapar_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO vyaapar_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO vyaapar_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO vyaapar_app;
