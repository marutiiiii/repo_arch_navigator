# Supabase Postgres setup

This version starts with an empty database. It does not copy or delete any old SQLite data. The existing `backend/.navigator/state.sqlite` file may be retained for rollback, but the new backend never reads it.

## Connection design

Use one Supabase project for local development and Render production. The `codemire_development` and `codemire_production` PostgreSQL roles need different passwords and separate connection strings. Application tables have environment-scoped keys, foreign keys, grants and forced RLS policies. The `codemire_test` role is for isolated tests. Runtime roles do not own the tables and have no `BYPASSRLS`; the non-login `codemire_owner` role owns schema objects. The backend verifies that `APP_ENV` matches the authenticated PostgreSQL role on each connection.

Use the **session pooler on port 5432** for a persistent Render backend on IPv4, or a direct port-5432 connection if IPv6 or the IPv4 add-on is available. Do not use the transaction pooler on port 6543. For the shared pooler, the username format is `codemire_production.[PROJECT_REF]` or `codemire_development.[PROJECT_REF]`. Copy the host and project reference from Supabase's **Connect** panel rather than constructing them. Require TLS with `sslmode=require`; `verify-full` plus the project's root certificate provides server verification. Percent-encode reserved characters in passwords in the URL. Keep every `DATABASE_URL` on the backend only.

## Apply schema and provision roles

1. Create the Supabase project and use a migration administrator connection. Apply the locally retained `backend/migrations/001_initial_postgres.sql` **once** to the empty project. This SQL file is excluded from Git by project policy; a fresh clone cannot initialize the database without a separate trusted copy. Use Supabase's SQL editor or a direct administrator `psql` connection. The migration is transactional, records version `1`, creates the tables, enables and forces RLS, and grants only the runtime operations the backend needs. Do not use a runtime role to apply migrations.
2. Confirm `SELECT version FROM codemire.schema_migrations` returns `1`. Inspect `pg_policies` and confirm each of the five application tables has development, production and test policies. Confirm the roles are `NOBYPASSRLS` and the owner is separate.
3. Enable login for the three runtime roles with administrator access: `ALTER ROLE codemire_development LOGIN;`, `ALTER ROLE codemire_production LOGIN;`, and `ALTER ROLE codemire_test LOGIN;`. Set **different random passwords** for each role. With `psql`, use `\password codemire_development` (and the corresponding commands for the other roles) so passwords are prompted for rather than saved in shell or SQL history. Never send these credentials in chat or commit them.
4. In Supabase Database settings, enable SSL enforcement if your deployment permits it. Configure `DATABASE_URL` with `sslmode=require` or `sslmode=verify-full` and an appropriate root certificate. The backend rejects missing TLS mode, wrong environment roles, transaction-pooler port 6543, and missing configuration.

The migration is a one-time file, not an automatic startup migration. Run later numbered migrations using an administrator/migration connection, review each diff, and retain old migration files. Do not run the integration test suite against this shared project.

## Deploy and then configure local development

1. In Render's backend environment settings, set `APP_ENV=production`, the production role's `DATABASE_URL`, and a **stable, unique** production `SECRET_KEY` of at least 32 characters. Set the existing `API_URL`, `FRONTEND_URL`, and OAuth/AI values as appropriate. Do not put database credentials in Vercel, `VITE_*` variables, source control or Docker images.
2. Deploy the backend only after the migration and role setup. `GET /health` must return `{"status":"ok"}`; it now checks database reachability and the authenticated role. Submit a public-repository job, poll `/jobs/<id>` through completion, check `/scan-history`, and verify sign-in/session/logout if OAuth is configured. Check failures with sanitized server logs, not by printing connection strings.
3. Then put `APP_ENV=development`, the development role's `DATABASE_URL`, and a different stable local `SECRET_KEY` in the **ignored** `backend/.env`. Restart the backend. Confirm `/health`, jobs, sessions and scan history locally. `docker compose` also reads this ignored file and sets `APP_ENV=development`.

The development and production URLs point to the same project but authenticate as different roles. A different `environment` value in a query cannot bypass RLS. A cloned repository or extracted snapshot remains on each backend's filesystem, so metadata paths are not shared between machines. Reanalyze after an ephemeral Render filesystem reset.

## Isolated integration tests

The fast backend tests use in-memory fixtures and mocked SQL calls. Real RLS, foreign-key, CRUD, JSON and scan-dedup checks are opt-in in `backend/tests/test_postgres_integration.py`. Create a separate **local** PostgreSQL database named `codemire_test_*`, apply the migration there, provision the four roles, and provide `CODEMIRE_ISOLATION_ADMIN_URL`, `CODEMIRE_ISOLATION_DEV_URL`, `CODEMIRE_ISOLATION_PROD_URL`, and `CODEMIRE_ISOLATION_TEST_URL` to the test process. The test refuses non-loopback hosts, mismatched databases, and names without the test prefix. It inserts only uniquely named fixtures and removes them afterward. Do not use development or production Supabase credentials for this suite.

## Rollback

If deployment fails, redeploy the previous backend version and restore its previous environment settings. Preserve `state.sqlite` and the SQL migration files. The previous version can read its old SQLite data; this migration deliberately does not transfer new Postgres records back into SQLite. Leave the Supabase schema in place while diagnosing the failure rather than dropping tables or roles. Revert the backend and Render configuration together so a version expecting SQLite never receives the Postgres-only settings.
