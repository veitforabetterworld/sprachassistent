import type { FastifyInstance } from "fastify";
import type { FastifyAuth } from "@veit/auth-server/fastify";
import { oidcOptionsFromEnv, registerFastifyOidc } from "@veit/oidc-client";

/**
 * Sign-in through the central account (ZITADEL on account.plenivo.de, veit-framework/docs/sso.md). Name, e-mail,
 * picture and the admin flag (project role `admin`) come from there on every login. Only accounts with the project
 * role `user` may use the assistant; the others land on /anmelden?sso_error=no_access.
 *
 * SSO_ISSUER (instance file), SSO_CLIENT_ID and SSO_CLIENT_SECRET (STATE_DIR/env, from veit-konto/scripts/provision.ts).
 * Without them there is no sign-in; under NODE_ENV=production that is a start error, unless the instance runs on the
 * emergency login alone (LOCAL_LOGIN=1, e.g. self-hosting with docker compose).
 */
export function registerSso(app: FastifyInstance, auth: FastifyAuth, prefix: string, publicUrl: string): void {
  const configured = ["SSO_ISSUER", "SSO_CLIENT_ID", "SSO_CLIENT_SECRET"].some((key) => process.env[key]?.trim());
  const sso = configured || process.env.LOCAL_LOGIN !== "1" ? oidcOptionsFromEnv() : null;
  if (!sso || !publicUrl) {
    app.log.warn("[sso] SSO_ISSUER/SSO_CLIENT_ID/SSO_CLIENT_SECRET or PUBLIC_URL/DOMAIN missing: no sign-in through the central account");
    return;
  }
  registerFastifyOidc(app, {
    ...sso,
    auth,
    prefix,
    // nginx passes /v1/… to the web API unchanged.
    redirectUri: `${publicUrl}${prefix}/auth/callback`,
    postLogoutRedirectUri: `${publicUrl}/`,
    requiredRoles: ["user"],
    deniedPath: "/anmelden",
  });
}
