import helmet from "@fastify/helmet";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { registerFastifyApiKeys } from "@veit/api-keys/fastify";
import { getAuthUser, registerFastifyAuth } from "@veit/auth-server/fastify";
import { checkDatabase } from "@veit/db";
import { createApp as createVeitApp, registerHealthRoutes } from "@veit/node-server";
import { AUTH_COOKIE, apiKeyService, authService, extendUser, isAdmin, verificationRequired } from "./accounts.js";
import { registerAdminRoutes } from "./admin.js";
import { pool } from "./db/client.js";
import { registerBodyParsers, registerErrorHandlers } from "./http.js";

/**
 * Web API of the admin area. nginx sends /v1/talk and /v1/health to the Rust voice server and everything else
 * under /v1 here. index.ts starts it; the tests start it on a free port.
 */
export const PREFIX = "/v1";

const OPEN_WHILE_UNVERIFIED = new Set([
  "POST /v1/auth/login",
  "POST /v1/auth/login/mfa",
  "POST /v1/auth/login/mfa/email",
  "POST /v1/auth/logout",
  "POST /v1/auth/register",
  "POST /v1/auth/verify-email",
  "POST /v1/auth/verification/resend",
  "POST /v1/auth/password-reset",
  "POST /v1/auth/password-reset/confirm",
  "GET /v1/auth/session",
  "GET /v1/auth/suggest-password",
  "GET /v1/ready",
  "GET /v1/health/ready",
]);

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

  // Session cookie spa_session, resolved on every request (getAuthUser).
  registerFastifyAuth(app, { service: authService, cookieName: AUTH_COOKIE, prefix: PREFIX, extendUser });

  // An account that has to confirm its address can only sign in, out and confirm while verification is on.
  app.addHook("preHandler", async (req, reply) => {
    if (!(await verificationRequired())) return;
    const user = getAuthUser(req);
    if (!user || user.emailVerifiedAt || (await isAdmin(user.id))) return;
    if (OPEN_WHILE_UNVERIFIED.has(`${req.method} ${pathOf(req)}`)) return;
    return reply.status(403).send({ error: "auth.email_not_verified", code: "auth.email_not_verified" });
  });

  // GET/POST/PATCH/DELETE /v1/me/api-keys. The voice server checks the keys itself, so no request is resolved here.
  registerFastifyApiKeys(app, {
    service: apiKeyService,
    prefix: PREFIX,
    attachEverywhere: false,
    userId: (req) => getAuthUser(req)?.id ?? null,
  });

  registerAdminRoutes(app, PREFIX);
  return app;
}
