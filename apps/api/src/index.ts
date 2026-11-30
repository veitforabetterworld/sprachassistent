import { ensureAccountSecrets } from "./accounts.js";
import { createApp } from "./app.js";
import { pool } from "./db.js";
import { env } from "./env.js";
import { pendingMigrations } from "./migrate.js";

/** Starts the web API (app.ts) once the database is migrated. */

const pending = await pendingMigrations();
if (pending.length) {
  throw new Error(`Datenbank nicht migriert (${pending.join(", ")}): pnpm --filter @sprachassistent/api migrate`);
}
await ensureAccountSecrets();

const server = createApp().listen(env.port, env.host, () => {
  console.log(`sprachassistent-web hört auf http://${env.host}:${env.port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void pool.end();
  });
}
