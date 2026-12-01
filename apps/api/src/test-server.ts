import type { Pool } from "pg";

/**
 * What the HTTP tests need from the app: a migrated database, the pool and the app on a free port. Only this file
 * knows how the app is built, so the tests themselves stay the same when the app changes.
 */
export type TestServer = { base: string; close(): Promise<void> };

export async function prepareTestDatabase(): Promise<Pool> {
  const { migrate } = await import("./db/migrate.js");
  await migrate();
  const { ensureAccountSecrets } = await import("./accounts.js");
  await ensureAccountSecrets();
  const { pool } = await import("./db/client.js");
  return pool;
}

export async function startTestServer(): Promise<TestServer> {
  const { createApp } = await import("./app.js");
  const app = await createApp();
  const address = await app.listen({ port: 0, host: "127.0.0.1" });
  return { base: address, close: () => app.close() };
}
