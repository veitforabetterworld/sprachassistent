import { API_KEYS_SCHEMA_SQL } from "@veit/api-keys/pg";
import { AUTH_SCHEMA_SQL } from "@veit/auth-server/pg";
import type { CodeMigration, PrepareStep } from "@veit/db/migrate";

/**
 * Code module of veit-db-migrate (deploy/release.conf, MIGRATE_CMD; locally `pnpm --filter @sprachassistent/api
 * db:migrate`). Loads no configuration and opens no connection; the runner brings its own.
 *
 * One run:
 *   1. prepareSteps: the schema of the framework packages (accounts, API keys). It belongs to the packages, which
 *      keep it idempotent; it runs every time and first, because the tables of sprachassistent refer to it.
 *   2. SQL from apps/api/drizzle (drizzle-kit generate from src/db/schema.ts). On a database that already has
 *      `devices` (the former db/migrations 0001 and 0002 plus data_0001_secret_box), 0000_baseline is only recorded.
 *   3. codeMigrations: data changes in TypeScript, once each, recorded in veit_code_migrations.
 *
 * The voice server (src/store.rs) refuses to start while an entry of drizzle/meta/_journal.json is missing.
 */

export const prepareSteps: PrepareStep[] = [
  { name: "auth-server", run: async ({ client }) => void (await client.query(AUTH_SCHEMA_SQL)) },
  { name: "api-keys", run: async ({ client }) => void (await client.query(API_KEYS_SCHEMA_SQL)) },
];

export const codeMigrations: CodeMigration[] = [];
