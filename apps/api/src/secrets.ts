import { createSecretBox, loadMasterKey } from "@veit/secret-box";
import "./env.js";
import { logError } from "./http.js";

/**
 * Provider keys, tool server tokens and secret settings (@veit/secret-box, `enc1:`). The key is
 * sha256(`${key}|sprachassistent-credentials`), the same as in src/secrets.rs, so the voice server reads what this
 * side writes.
 *
 * The key material is the instance's master key: on the host the file STATE_DIR/keys/master.key (mode 600, folder
 * 700; or VEIT_MASTER_KEY_FILE), not in the database and not in STATE_DIR/env. Without STATE_DIR (locally, tests)
 * CREDENTIALS_KEY from the environment. The file holds the same value as the former CREDENTIALS_KEY, so stored
 * values stay readable. Without a key the API does not start.
 */

export const CREDENTIALS_CONTEXT = "sprachassistent-credentials";
/** TOTP secrets in users; key material is the generated setting auth_mfa_key. */
export const MFA_TOTP_CONTEXT = "sprachassistent-mfa-totp";

let cached: string | null = null;

/** The master key; throws with a clear message when it is missing or the file is too open. */
export function credentialsKey(): string {
  if (cached !== null) return cached;
  if (process.env.STATE_DIR || process.env.VEIT_MASTER_KEY_FILE) {
    cached = loadMasterKey();
  } else {
    const key = process.env.CREDENTIALS_KEY?.trim() ?? "";
    if (!key) throw new Error("Hauptschlüssel fehlt: STATE_DIR/keys/master.key (Host) bzw. CREDENTIALS_KEY in .env (lokal)");
    cached = key;
  }
  return cached;
}

export const credentialsBox = createSecretBox({ key: credentialsKey, context: CREDENTIALS_CONTEXT });

/** Empty string when the value cannot be opened (logged), so ciphertext is never sent on. */
export function openSecret(stored: string): string {
  try {
    return credentialsBox.decrypt(stored);
  } catch (error) {
    logError(error, "secret not readable");
    return "";
  }
}
