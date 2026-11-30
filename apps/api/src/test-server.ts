import type { AddressInfo } from "node:net";
import type { Pool } from "pg";

/**
 * What the HTTP tests need from the app: a migrated database, the pool and the app on a free port. Only this file
 * knows how the app is built, so the tests themselves stay the same when the app changes.
 */
export type TestServer = { base: string; close(): Promise<void> };

export async function prepareTestDatabase(): Promise<Pool> {
  const { migrate } = await import("./migrate.js");
  await migrate();
  const { ensureAccountSecrets } = await import("./accounts.js");
  await ensureAccountSecrets();
  const { pool } = await import("./db.js");
  return pool;
}

export async function startTestServer(): Promise<TestServer> {
  const { createApp } = await import("./app.js");
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
