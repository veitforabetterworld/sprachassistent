import helmet from "@fastify/helmet";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { registerFastifyApiKeys } from "@veit/api-keys/fastify";
import { getAuthUser, registerFastifyAuth } from "@veit/auth-server/fastify";
import { checkDatabase } from "@veit/db";
import { createApp as createVeitApp, registerHealthRoutes } from "@veit/node-server";
import { AUTH_COOKIE, apiKeyService, authService } from "./accounts.js";
import { registerAdminRoutes } from "./admin.js";
import { pool } from "./db/client.js";
import { env } from "./env.js";
import { registerBodyParsers, registerErrorHandlers } from "./http.js";
import { registerSso } from "./sso.js";

/**
 * Web API of the admin area. nginx sends /v1/talk and /v1/health to the Rust voice server and everything else
 * under /v1 here. index.ts starts it; the tests start it on a free port.
 */
export const PREFIX = "/v1";

const pathOf = (req: FastifyRequest) => req.url.split("?")[0];

/** 404 as `{ code: not_found }`; under /v1/admin without a session 401 like the admin routes. */
function notFound(req: FastifyRequest, reply: FastifyReply) {
  if (pathOf(req).startsWith(`${PREFIX}/admin/`) && !getAuthUser(req)) {
    return reply.status(401).send({ code: "auth.unauthenticated" });
  }
  return reply.status(404).send({ code: "not_found" });
}

export async function createApp(): Promise<FastifyInstance> {
  const app = await createVeitApp({
    // nginx on the Pi sets X-Forwarded-For; one hop over loopback.
    trustProxy: "loopback",
    bodyLimit: 1024 * 1024,
    // Admin web and API come from the same origin; no CORS headers (as before).
    corsOrigins: false,
  });
  await app.register(helmet);
  registerBodyParsers(app);
  registerErrorHandlers(app, notFound);

  // Alive as before: GET /v1/ready { ok: true }. Ready (database reachable): GET /v1/health/ready, checked by
  // release.sh. GET /v1/health of the web API is not reachable from outside: nginx sends it to the voice server.
  app.get(`${PREFIX}/ready`, async () => ({ ok: true }));
  registerHealthRoutes(app, { serviceName: "sprachassistent-web", prefix: PREFIX, checks: { db: () => checkDatabase(pool) } });

  // Session cookie spa_session, resolved on every request (getAuthUser). Accounts come from the central account
  // (sso.ts); the local account routes (register, password, MFA) only as emergency login with LOCAL_LOGIN=1.
  const auth = registerFastifyAuth(app, {
    service: authService,
    cookieName: AUTH_COOKIE,
    prefix: PREFIX,
    localLogin: process.env.LOCAL_LOGIN === "1",
  });
  registerSso(app, auth, PREFIX, env.publicUrl);

  // GET/POST/PATCH/DELETE /v1/me/api-keys. The voice server checks the keys itself, so no request is resolved here.
  registerFastifyApiKeys(app, {
    service: apiKeyService,
    prefix: PREFIX,
    attachEverywhere: false,
    userId: (req) => getAuthUser(req)?.id ?? null,
  });

  registerAdminRoutes(app, PREFIX, auth);
  return app;
}
