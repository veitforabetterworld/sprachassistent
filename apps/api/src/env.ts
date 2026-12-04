import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Repository root (or release directory), from src/ (tsx) and dist/ (node) alike. */
export const ROOT = resolve(import.meta.dirname, "../../..");

/*
 * Configuration. On the host (instance `sprachassistent`, deploy/) pm2 sets nothing secret: Node reads STATE_DIR/env
 * and the instance file /etc/veit/<instance>/instance.env itself through --env-file
 * (veit-framework/scripts/deploy/ecosystem.cjs); the ecosystem adds PORT, HOST, DOMAIN and STATE_DIR. STATE_DIR/env
 * holds SSO_CLIENT_ID and SSO_CLIENT_SECRET, the instance file SSO_ISSUER (sso.ts).
 * Locally the API reads the .env in the repo root. Everything but the database, addresses and the key lives in the
 * database (app_settings).
 */
const envFile = resolve(ROOT, ".env");
if (existsSync(envFile) && process.env.NODE_ENV !== "test" && !process.env.STATE_DIR) process.loadEnvFile(envFile);

export const env = {
  databaseUrl:
    process.env.DATABASE_URL ?? "postgres://sprachassistent:sprachassistent@localhost:5432/sprachassistent",
  // PORT/HOST from the ecosystem; WEB_API_PORT/WEB_API_HOST as before in a local .env.
  host: process.env.HOST ?? process.env.WEB_API_HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? process.env.WEB_API_PORT ?? 3022),
  /** The Rust voice server; its /internal routes are not exposed by nginx. On the host PORT_VOICE of the instance. */
  voiceUrl: process.env.VOICE_URL ?? `http://127.0.0.1:${process.env.PORT_VOICE ?? 3020}`,
  /** Address of the admin area as the browser sees it (sign-in through the central account, sso.ts). */
  publicUrl: (process.env.PUBLIC_URL || (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : "")).replace(/\/+$/, ""),
};
