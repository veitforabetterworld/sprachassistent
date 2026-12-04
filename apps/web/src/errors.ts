import { VeitApiError } from "@veit/react-auth";
import { errorTexts, tr } from "./i18n";

/** The result of a test against a model or a tool server; `detail` is what the other side said. */
export type Failure = { code: string; detail?: string };

/**
 * Our sentence per server code (apps/api, src/failure.rs) and the field names of the forms. General codes (offline,
 * 5xx, validation, auth.*, api_keys.*) come from @veit/react-i18n.
 */
export const { errorText, codeText } = errorTexts({
  codes: {
    "account.delete_self": "errDeleteSelf",
    "device.not_found": "errDeviceNotFound",
    "device.missing": "errDeviceMissing",
    "key.unknown": "errKeyUnknown",
    "key.wrong_device": "errKeyWrongDevice",
    "provider.not_found": "errProviderNotFound",
    "run.not_found": "errRunNotFound",
    "tool.not_found": "errToolNotFound",
    "secrets.key_missing": "errSecretsKeyMissing",
    "settings.body_invalid": "errSettingsInvalid",
    "settings.unknown_key": "errSettingsUnknownKey",
    "settings.value_invalid": "errSettingsValueInvalid",
    "settings.not_secret": "errSettingsNotSecret",
    "settings.smtp_missing": "errSmtpMissing",
    "settings.test_mail_failed": "errTestMailFailed",
    "voice.unreachable": "errVoiceUnreachable",
    "speech.no_audio": "errSpeechNoAudio",
    "speech.bad_audio": "errSpeechBadAudio",
    "speech.upload_broken": "errSpeechUploadBroken",
    "speech.recording_too_long": "errSpeechTooLong",
    "speech.stt_unavailable": "errSttUnavailable",
    "speech.voice_unavailable": "errVoiceUnavailable",
    "llm.not_configured": "errLlmNotConfigured",
    "llm.unauthorized": "errLlmUnauthorized",
    "llm.model_not_found": "errLlmModelNotFound",
    "llm.too_large": "errLlmTooLarge",
    "llm.at_limit": "errLlmAtLimit",
    "llm.bad_request": "errLlmBadRequest",
    "llm.unavailable": "errLlmUnavailable",
    "llm.timeout": "errLlmTimeout",
    "llm.unreachable": "errLlmUnreachable",
    "llm.empty_reply": "errLlmEmptyReply",
    "llm.failed": "errLlmFailed",
    "mcp.not_found": "errMcpNotFound",
    "mcp.disabled": "errMcpDisabled",
    "mcp.stdio_disabled": "errMcpStdioDisabled",
    "mcp.no_url": "errMcpNoUrl",
    "mcp.timeout": "errMcpTimeout",
    "mcp.unauthorized": "errMcpUnauthorized",
    "mcp.unreachable": "errMcpUnreachable",
    "mcp.failed": "errMcpFailed",
    "mcp.not_oauth": "errMcpNotOauth",
    "mcp.oauth_not_connected": "errMcpOauthNotConnected",
    "mcp.oauth_not_configured": "errMcpOauthNotConfigured",
    "mcp.oauth_refresh_failed": "errMcpOauthRefreshFailed",
  },
  fields: {
    name: "name",
    base_url: "baseUrl",
    model: "model",
    api_key: "apiKey",
    voice: "voice",
    speed: "speed",
    persona: "persona",
    max_iterations: "maxIterations",
    busy_phrase: "busyPhrase",
    still_busy_phrase: "stillBusyPhrase",
    url: "mcpUrl",
    context: "contextTitle",
    text: "testText",
  },
});

export { veitErrorDetail as errorDetail } from "@veit/react-i18n";

/** Why the browser gave no microphone. */
export function micErrorText(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return tr("errMicDenied");
  if (name === "NotFoundError" || name === "OverconstrainedError") return tr("errMicMissing");
  return tr("errMicFailed");
}

/**
 * The JSON body of a raw fetch answer (audio up- and downloads, which veitFetchJson does not send), or VeitApiError
 * with code, detail and fields for a status outside 2xx, like veitFetchJson.
 */
export async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  type Body = { code?: unknown; detail?: unknown; fields?: unknown };
  let body: Body | null = null;
  try {
    body = text ? (JSON.parse(text) as Body) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new VeitApiError(res.status, typeof body?.code === "string" ? body.code : `http_${res.status}`, [], {
      detail: typeof body?.detail === "string" ? body.detail : undefined,
      fields: Array.isArray(body?.fields) ? body.fields.map(String) : undefined,
    });
  }
  return body as T;
}
