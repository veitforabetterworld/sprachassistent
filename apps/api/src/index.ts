import { listen } from "@veit/node-server";
import { ensureAccountSecrets } from "./accounts.js";
import { createApp } from "./app.js";
import { pool } from "./db/client.js";
import { pendingMigrations } from "./db/migrate.js";
import { env } from "./env.js";
import { startRetention } from "./retention.js";
import { credentialsKey } from "./secrets.js";

/** Starts the web API (app.ts) once the database is migrated. Migrating is release.sh's job (MIGRATE_CMD). */

const pending = await pendingMigrations();
if (pending.length) {
  throw new Error(`Datenbank nicht migriert (${pending.join(", ")}): pnpm --filter @sprachassistent/api db:migrate`);
}
credentialsKey();
await ensureAccountSecrets();

const app = await createApp();
await listen(app, { port: env.port, host: env.host });
console.log(`sprachassistent-web hört auf http://${env.host}:${env.port}`);
startRetention();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().finally(() => pool.end());
  });
}
