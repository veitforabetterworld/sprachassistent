import type { FastifyRequest } from "fastify";
import { AuthService, authFail, isAuthError, type AuthMailer, type RequestInfo, type UserId } from "@veit/auth-server";
import { createPgAuthStore } from "@veit/auth-server/pg";
import { createSmtpMailer, createSmtpSender, germanMailTexts } from "@veit/auth-server/smtp";
import { smtpSettingsFromAppSettings } from "@veit/app-settings/smtp";
import { createSecretBox } from "@veit/secret-box";
import { ApiKeyError, ApiKeyService, type ApiKeyInput } from "@veit/api-keys";
import { createPgApiKeyStore } from "@veit/api-keys/pg";
import { pool } from "./db/client.js";
import { HttpError } from "./http.js";
import { MFA_TOTP_CONTEXT } from "./secrets.js";
import { appSettings } from "./settings.js";

/**
 * Accounts (veit-framework: @veit/auth-server, @veit/api-keys).
 *
 * Admins sign in with a session cookie. An API key belongs to one chatbot of its owner. The stored
 * permission is fixed; the voice server checks the key against user_api_keys.
 */

export const DEVICE_TALK = "device.talk";
/** Key prefix, also checked by the voice server. */
export const KEY_PREFIX = "spa";

let mfaKey = "";
let pepper = "";
let keySecret = "";

export async function ensureAccountSecrets(): Promise<void> {
  mfaKey = await appSettings.ensureGenerated("auth_mfa_key");
  pepper = await appSettings.ensureGenerated("api_key_pepper");
  keySecret = await appSettings.ensureGenerated("api_key_secret");
}

export async function isAdmin(userId: UserId): Promise<boolean> {
  const result = await pool.query<{ is_admin: boolean }>(`SELECT is_admin FROM users WHERE id = $1`, [userId]);
  return result.rows[0]?.is_admin ?? false;
}

/** On: a new account must confirm its address before it can use the app. Off when no SMTP is set up. */
export async function verificationRequired(): Promise<boolean> {
  return (await appSettings.get("account_verification")) === "1";
}

export async function setVerificationRequired(on: boolean): Promise<void> {
  await appSettings.set("account_verification", on ? "1" : "0");
}

const smtpSettings = smtpSettingsFromAppSettings(appSettings);
const smtpMailer = createSmtpMailer(smtpSettings, germanMailTexts("Sprachassistent"));
/** Mails of the app itself (the admin's test mail), through the same SMTP settings as the account mails. */
const mailSender = createSmtpSender(smtpSettings);

/**
 * Sends a test mail with the saved SMTP settings to the signed-in admin. settings.smtp_missing without a usable
 * configuration, settings.test_mail_failed with the server's answer as detail when sending fails.
 */
export async function sendSmtpTestMail(to: string): Promise<void> {
  if (!(await mailSender.configured())) throw new HttpError(400, "settings.smtp_missing");
  try {
    await mailSender.send({
      to,
      subject: "Sprachassistent: Test-Mail",
      text: "Diese Test-Mail kommt aus dem Adminbereich. Der Mailversand ist richtig eingerichtet.",
    });
  } catch (error) {
    throw new HttpError(502, "settings.test_mail_failed", error instanceof Error ? error.message : String(error));
  }
}
const mailer: AuthMailer = {
  ...smtpMailer,
  sendVerification: async (input) => {
    if (!(await verificationRequired())) return;
    await smtpMailer.sendVerification(input);
  },
};

export const authService = new AuthService({
  store: createPgAuthStore(pool),
  mailer,
  secretBox: createSecretBox({ key: () => mfaKey, context: MFA_TOTP_CONTEXT }),
  totpIssuer: "Sprachassistent",
  // Pages of apps/web.
  verifyEmailUrl: (token, origin) => `${origin}/e-mail-bestaetigen?token=${encodeURIComponent(token)}`,
  resetPasswordUrl: (token, origin) => `${origin}/passwort-neu?token=${encodeURIComponent(token)}`,
  // First setup: the first account becomes admin without waiting for a mail (SMTP is set in the admin area).
  afterRegister: async (userId) => {
    await pool.query(
      `UPDATE users SET is_admin = true WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM users WHERE is_admin)`,
      [userId],
    );
    if (await verificationRequired()) return;
    await pool.query(
      `UPDATE users SET email_verified_at = NOW(), email_verification_token = NULL, email_verification_expires_at = NULL WHERE id = $1`,
      [userId],
    );
  },
  beforeDeleteUser: async (userId) => {
    if (await isAdmin(userId)) {
      const others = await pool.query(`SELECT 1 FROM users WHERE is_admin AND id <> $1 LIMIT 1`, [userId]);
      if (others.rowCount === 0) authFail("auth.last_admin", 400);
    }
    await pool.query(`DELETE FROM native_tool_policies WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM oauth_states WHERE user_id = $1`, [userId]);
  },
});

/** For registerFastifyAuth (app.ts): session cookie and the fields of GET /me and the login answers. */
export const AUTH_COOKIE = "spa_session";
export const extendUser = async (user: { id: UserId }) => ({
  is_admin: await isAdmin(user.id),
  verification_required: await verificationRequired(),
});

export type AccountRow = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  email_verified_at: string | null;
  is_admin: boolean;
  created_at: string;
};

const ACCOUNT_COLUMNS = `id::text, email, first_name, last_name, email_verified_at, is_admin, created_at`;

export async function listAccounts(): Promise<AccountRow[]> {
  const result = await pool.query<AccountRow>(`SELECT ${ACCOUNT_COLUMNS} FROM users ORDER BY id`);
  return result.rows;
}

export async function approveAccount(id: string): Promise<AccountRow> {
  const result = await pool.query<AccountRow>(
    `UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()),
       email_verification_token = NULL, email_verification_expires_at = NULL
     WHERE id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
    [id],
  );
  if (!result.rows[0]) throw new HttpError(404, "auth.user_not_found");
  return result.rows[0];
}

export async function removeAccount(actorId: UserId, targetId: string): Promise<void> {
  if (String(actorId) === targetId) throw new HttpError(400, "account.delete_self");
  const exists = await pool.query(`SELECT 1 FROM users WHERE id = $1`, [targetId]);
  if (!exists.rows[0]) throw new HttpError(404, "auth.user_not_found");
  try {
    await authService.deleteAccount(targetId);
  } catch (error) {
    if (isAuthError(error) && error.code === "auth.last_admin") {
      throw new HttpError(400, "auth.last_admin");
    }
    throw error;
  }
}

function firstHeader(req: FastifyRequest, name: string): string {
  const value = req.headers[name];
  return String(Array.isArray(value) ? value[0] : (value ?? "")).split(",")[0].trim();
}

/** Like @veit/auth-server: origin of the web app from X-Forwarded-Proto/-Host (nginx), for the link in the mail. */
function requestInfo(req: FastifyRequest): RequestInfo {
  const proto = req.protocol === "https" || firstHeader(req, "x-forwarded-proto") === "https" ? "https" : "http";
  const host = firstHeader(req, "x-forwarded-host") || firstHeader(req, "host") || "localhost";
  return { ip: req.ip ?? null, userAgent: firstHeader(req, "user-agent") || null, origin: `${proto}://${host}`, deviceName: null };
}

export async function sendResetLink(targetId: string, req: FastifyRequest): Promise<void> {
  const row = await pool.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [targetId]);
  if (!row.rows[0]) throw new HttpError(404, "auth.user_not_found");
  try {
    await authService.requestPasswordReset(row.rows[0].email, requestInfo(req));
  } catch (error) {
    if (!isAuthError(error)) throw error;
    throw new HttpError(error.status, error.code);
  }
}

/** A key always carries the fixed permission and exactly one chatbot. */
function oneChatbot(resources: string[] | undefined): string[] {
  const ids = [...new Set((resources ?? []).filter(Boolean))];
  if (ids.length !== 1) throw new ApiKeyError("api_keys.one_device", 400);
  return ids;
}

class ChatbotApiKeyService extends ApiKeyService {
  override create(userId: UserId, input: ApiKeyInput) {
    return super.create(userId, {
      ...input,
      permissions: [DEVICE_TALK],
      allResources: false,
      resources: oneChatbot(input.resources),
    });
  }

  override update(userId: UserId, id: string, patch: Partial<ApiKeyInput>) {
    const next: Partial<ApiKeyInput> = { ...patch, permissions: [DEVICE_TALK] };
    if (patch.allResources || patch.resources !== undefined) {
      next.allResources = false;
      next.resources = oneChatbot(patch.resources);
    }
    return super.update(userId, id, next);
  }
}

export const apiKeyService = new ChatbotApiKeyService({
  store: createPgApiKeyStore(pool),
  permissions: [DEVICE_TALK],
  prefix: KEY_PREFIX,
  pepper: () => pepper,
  // Keys stay revealable, so they can be copied into a chatbot again later.
  secret: () => keySecret,
  // A key may only name a chatbot of its own user.
  foreignResources: async (userId, resources) => {
    if (resources.length === 0) return [];
    const known = await pool.query<{ id: string }>(
      `SELECT id::text FROM devices WHERE user_id = $1 AND id::text = ANY($2)`,
      [userId, resources],
    );
    const ids = new Set(known.rows.map((row) => row.id));
    return resources.filter((resource) => !ids.has(resource));
  },
});
