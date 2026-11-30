import express from "express";
import helmet from "helmet";
import { getAuthUser } from "@veit/auth-server/express";
import { apiKeys, auth, isAdmin, verificationRequired } from "./accounts.js";
import { adminRouter } from "./admin.js";

/**
 * Web API of the admin area. nginx sends /v1/talk and /v1/health to the Rust voice server and everything else
 * under /v1 here. index.ts starts it; the tests start it on a free port.
 */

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
]);

export function createApp(): express.Express {
  const app = express();
  app.set("trust proxy", "loopback");
  app.use(helmet());
  app.use(express.json({ limit: "1mb" }));
  app.use(auth.attachUser);

  app.get("/v1/ready", (_req, res) => {
    res.json({ ok: true });
  });

  app.use((req, res, next) => {
    verificationRequired()
      .then(async (required) => {
        if (!required) return next();
        const user = getAuthUser(req);
        if (!user || user.emailVerifiedAt || (await isAdmin(user.id))) return next();
        if (OPEN_WHILE_UNVERIFIED.has(`${req.method} ${req.path}`)) return next();
        res.status(403).json({ error: "auth.email_not_verified", code: "auth.email_not_verified" });
      })
      .catch(next);
  });
  app.use("/v1/admin", adminRouter());
  app.use("/v1", auth.router);
  app.use("/v1", apiKeys.router);
  return app;
}
