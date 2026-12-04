import { AuthService, type UserId } from "@veit/auth-server";
import { createPgAuthStore } from "@veit/auth-server/pg";
import { createSmtpMailer, createSmtpSender, germanMailTexts } from "@veit/auth-server/smtp";
import { smtpSettingsFromAppSettings } from "@veit/app-settings/smtp";
import { createSecretBox } from "@veit/secret-box";
import { ApiKeyError, ApiKeyService, type ApiKeyInput } from "@veit/api-keys";
import { createPgApiKeyStore } from "@veit/api-keys/pg";
import { pool } from "./db/client.js";
import { MFA_TOTP_CONTEXT } from "./secrets.js";
import { appSettings } from "./settings.js";

/**
 * Accounts (veit-framework: @veit/auth-server, @veit/api-keys).
 *
 * Accounts come from the central account (sso.ts): name, e-mail, picture and users.is_admin (project role `admin`)
 * follow it on every login, and a session cookie keeps the user signed in. Register, password and mails exist here
 * only for the emergency login (LOCAL_LOGIN=1). An API key belongs to one chatbot of its owner. The stored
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

const smtpSettings = smtpSettingsFromAppSettings(appSettings);
const smtpMailer = createSmtpMailer(smtpSettings, germanMailTexts("Sprachassistent"));
/** Mails of the app itself (the admin's test mail), through the same SMTP settings as the account mails. */
export const mailSender = createSmtpSender(smtpSettings);

export const authService = new AuthService({
  store: createPgAuthStore(pool),
  // Accounts made in the emergency login count as confirmed (afterRegister): no confirmation mail.
  mailer: { ...smtpMailer, sendVerification: async () => {} },
  secretBox: createSecretBox({ key: () => mfaKey, context: MFA_TOTP_CONTEXT }),
  totpIssuer: "Sprachassistent",
  // Pages of apps/web.
  verifyEmailUrl: (token, origin) => `${origin}/e-mail-bestaetigen?token=${encodeURIComponent(token)}`,
  resetPasswordUrl: (token, origin) => `${origin}/passwort-neu?token=${encodeURIComponent(token)}`,
  // Emergency login (LOCAL_LOGIN=1): an account made here counts as confirmed right away. Nobody becomes admin here;
  // admin is who has the role `admin` in the central account.
  afterRegister: async (userId) => {
    await pool.query(
      `UPDATE users SET email_verified_at = NOW(), email_verification_token = NULL, email_verification_expires_at = NULL WHERE id = $1`,
      [userId],
    );
  },
  // The last admin is kept by the framework (auth.last_admin).
  beforeDeleteUser: async (userId) => {
    await pool.query(`DELETE FROM native_tool_policies WHERE user_id = $1`, [userId]);
    await pool.query(`DELETE FROM oauth_states WHERE user_id = $1`, [userId]);
  },
});

/** For registerFastifyAuth (app.ts): the session cookie. */
export const AUTH_COOKIE = "spa_session";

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
