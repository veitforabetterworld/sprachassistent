import { resolve } from "node:path";
import { runMigrationsWithPool, type MigrationResult, type RunMigrationsOptions } from "@veit/db/migrate";
import { ROOT } from "../env.js";
import { pool } from "./client.js";
import { codeMigrations, prepareSteps } from "./migrations.js";

/**
 * The same migrations as `veit-db-migrate` at deploy (deploy/release.conf), from inside the process: for the tests and
 * the start-up check of the API. The API itself never migrates; it does not start while something is missing.
 */

export const MIGRATIONS_FOLDER = resolve(ROOT, "apps/api/drizzle");

const options = (log: RunMigrationsOptions["log"]): Omit<RunMigrationsOptions, "client" | "pool"> => ({
  migrationsFolder: MIGRATIONS_FOLDER,
  baseline: { ifTableExists: "public.devices" },
  prepare: prepareSteps,
  codeMigrations,
  log,
});

/** Applies what is missing (tests, local development). */
export async function migrate(log: RunMigrationsOptions["log"] = () => {}): Promise<MigrationResult> {
  return runMigrationsWithPool(pool, options(log));
}

/** SQL and code migrations not applied yet (dry run); the API only starts without any. */
export async function pendingMigrations(): Promise<string[]> {
  const result = await runMigrationsWithPool(pool, { ...options(() => {}), dryRun: true });
  return [...(result.baseline === "marked" ? ["0000_baseline (verbuchen)"] : []), ...result.sql, ...result.code];
}
