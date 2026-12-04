/// <reference types="vite/client" />
import { createAuthProvider, createOidcAuthClient, useAuth, veitFetchJson, type VeitWireUser } from "@veit/react-auth";
import { createRestAccountClient } from "@veit/react-account";
import { createRestApiKeysClient } from "@veit/react-api-keys";
import { createRestAppSettingsClient } from "@veit/react-app-settings";
import { formatLocalizedDateTime } from "@veit/intl";
import { getActiveLocale } from "./i18n/locale";
import { readJson, type Failure } from "./errors";

/** The web API (apps/api) behind nginx and the Vite proxy. */
export const API_BASE = "/v1";
/** Sign-in: server route of @veit/oidc-client, straight on to the central account. */
export const LOGIN_URL = `${API_BASE}/auth/login`;

/** The central account (single sign-on): profile, password, two-factor login, registration. */
export const ACCOUNT_URL = import.meta.env.VITE_ACCOUNT_URL || "https://account.plenivo.de/konto";

/** Signed-in user as apps/api sends it (@veit/auth-server), with the admin flag (role in the account) and picture. */
export type AccountUser = VeitWireUser & { is_admin: boolean; picture_url?: string | null };

/** Sign-in and sign-out go through /v1/auth/login and /logout (@veit/oidc-client in apps/api). */
export const authClient = createOidcAuthClient<AccountUser>(API_BASE, (wire) => wire as AccountUser);
export const accountClient = createRestAccountClient("/v1", veitFetchJson, (iso) => formatLocalizedDateTime(getActiveLocale(), iso));
export const apiKeysClient = createRestApiKeysClient("/v1", veitFetchJson);
export const settingsClient = createRestAppSettingsClient("/v1/admin/settings", veitFetchJson);
export const AuthProvider = createAuthProvider<AccountUser>(authClient);
/** The one permission of a chatbot key (apps/api accounts.ts). */
export const DEVICE_TALK = "device.talk";

export function useAccount() {
  return useAuth<AccountUser>();
}

export { errorDetail, errorText, codeText, type Failure } from "./errors";

const admin = <T>(path: string, method = "GET", body?: unknown) => veitFetchJson<T>(`/v1/admin${path}`, { method, body });

export type Device = {
  id: string;
  name: string;
  voice: string;
  speed: number;
  persona: string;
  provider_id: string | null;
  max_iterations: number;
  busy_phrase: string;
  still_busy_phrase: string;
  tools_enabled: boolean;
};
export type DeviceInput = Omit<Device, "id">;

export type Provider = {
  id: string;
  name: string;
  base_url: string;
  model: string;
  enabled: boolean;
  priority: number;
  /** A first reply without a tool goes back once with a hint to use one. Off by default. */
  nudge_tools: boolean;
  api_key_set: boolean;
  api_key_hint: string;
};
export type ProviderInput = Omit<Provider, "id" | "api_key_set" | "api_key_hint"> & { api_key: string };
export type ProviderDraft = Pick<ProviderInput, "name" | "base_url" | "model" | "api_key"> & { id: string | null };

export type Voice = { id: string; label: string };
export type ToolCallMeta = { id?: string; name?: string; arguments?: string };
export type Message = {
  id: string;
  role: string;
  content: string;
  created_at: string;
  metadata?: { tool_calls?: ToolCallMeta[]; name?: string; tool_call_id?: string };
};
export type Health = { db: boolean; stt: boolean; voices: string[] };
export type ToolEffect = "auto" | "confirm" | "deny";
export type McpServer = {
  id: string;
  name: string;
  preset: string;
  transport: string;
  url: string;
  command: string;
  enabled: boolean;
  auth_type: string;
  secret_set: boolean;
  oauth_set: boolean;
  status: string;
  /** A code, see errors.ts; the detail is what the server said. */
  last_error: string;
  last_error_detail: string;
  last_ok_at: string | null;
};
export type McpInput = {
  name: string;
  preset: string;
  transport: string;
  url: string;
  command: string;
  enabled: boolean;
  auth_type: string;
  secret: string;
};
export type McpTool = {
  server_id: string;
  name: string;
  description: string;
  enabled: boolean;
  effect: string | null;
  present: boolean;
};
export type NativeTool = { name: string; effect: ToolEffect; enabled: boolean };
export type AdminAccount = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  email_verified_at: string | null;
  is_admin: boolean;
  created_at: string;
};

export const adminApi = {
  status: () => admin<Health>("/status"),
  voices: async () => (await admin<{ voices: Voice[] }>("/voices")).voices,

  users: () => admin<{ users: AdminAccount[] }>("/users"),
  deleteUser: (id: string) => admin<null>(`/users/${id}`, "DELETE"),
  /** Test mail with the saved SMTP settings to the signed-in admin. */
  testMail: () => admin<{ ok: boolean }>("/settings/test-mail", "POST", {}),

  providers: async () => (await admin<{ providers: Provider[] }>("/providers")).providers,
  createProvider: (input: ProviderInput) => admin<Provider>("/providers", "POST", input),
  updateProvider: (id: string, input: ProviderInput) => admin<Provider>(`/providers/${id}`, "PUT", input),
  deleteProvider: (id: string) => admin<null>(`/providers/${id}`, "DELETE"),
  providerKey: async (id: string) => (await admin<{ key: string }>(`/providers/${id}/key`)).key,
  /** Tests the dialog's values; an empty key uses the one stored under `id`. */
  testProvider: (draft: ProviderDraft) =>
    admin<{ ok: boolean; reply?: string; error?: Failure; ms: number }>("/providers/test", "POST", draft),
  testProviderTools: (draft: ProviderDraft) =>
    admin<{ ok: boolean; called?: boolean; reply?: string; error?: Failure; ms: number }>("/providers/tool-test", "POST", draft),
  providerChoices: async () => (await admin<{ providers: { id: string; name: string }[] }>("/provider-choices")).providers,

  devices: async () => (await admin<{ devices: Device[] }>("/devices")).devices,
  createDevice: (input: DeviceInput) => admin<Device>("/devices", "POST", input),
  updateDevice: (id: string, input: DeviceInput) => admin<Device>(`/devices/${id}`, "PUT", input),
  deleteDevice: (id: string) => admin<null>(`/devices/${id}`, "DELETE"),
  chat: (id: string, text: string) =>
    admin<{ reply: string; ms: number; run_id: string | null; status: string }>(`/devices/${id}/chat`, "POST", { text }),
  runs: (id: string) =>
    admin<{
      runs: {
        id: string;
        channel: string;
        status: string;
        user_text: string;
        final_text: string;
        iterations: number;
        input_tokens: number;
        output_tokens: number;
        error: string;
        started_at: string;
        finished_at: string | null;
      }[];
    }>(`/devices/${id}/runs`),
  runSteps: (id: string) =>
    admin<{ steps: { seq: number; kind: string; name: string; payload: unknown; duration_ms: number; error: string }[] }>(`/runs/${id}`),

  mcp: () =>
    admin<{
      servers: McpServer[];
      tools: McpTool[];
    }>("/mcp"),
  createMcp: (input: McpInput) => admin<McpServer>("/mcp", "POST", input),
  updateMcp: (id: string, input: McpInput) => admin<McpServer>(`/mcp/${id}`, "PUT", input),
  deleteMcp: (id: string) => admin<null>(`/mcp/${id}`, "DELETE"),
  discoverMcp: (id: string) => admin<{ ok: boolean; tools?: number; error?: Failure }>(`/mcp/${id}/discover`, "POST", {}),
  updateMcpTool: (serverId: string, name: string, body: { enabled: boolean; effect: ToolEffect }) =>
    admin<McpTool>(`/mcp/${encodeURIComponent(serverId)}/tools/${encodeURIComponent(name)}`, "PUT", body),
  nativeTools: () => admin<{ tools: NativeTool[] }>("/tools/native"),
  updateNativeTool: (name: string, body: { enabled: boolean; effect: ToolEffect }) =>
    admin<NativeTool>(`/tools/native/${name}`, "PUT", body),

  memory: (id: string) => admin<{ context: string; messages: Message[] }>(`/devices/${id}/memory`),
  clearMemory: (id: string, what: "context" | "messages" | "all") => admin<null>(`/devices/${id}/memory?what=${what}`, "DELETE"),
  setContext: (id: string, context: string) => admin<{ context: string }>(`/devices/${id}/context`, "PUT", { context }),
  deleteMessage: (id: string, messageId: string) => admin<null>(`/devices/${id}/messages/${messageId}`, "DELETE"),
};

/** Same recognizer as the speaker on the Pi. Empty text means silence. */
export async function transcribe(wav: Blob): Promise<string> {
  const res = await fetch("/v1/admin/transcribe", {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "audio/wav" }, // i18n-ignore: mime type
    body: wav,
  });
  const data = await readJson<{ text?: string }>(res);
  return data?.text ?? "";
}

/** The device's voice as a playable blob URL (POST, so not a plain <audio src>). */
export async function speakUrl(deviceId: string, text: string): Promise<string> {
  const res = await fetch(`/v1/admin/devices/${deviceId}/speak`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) await readJson(res);
  // The voice server streams a WAV of unknown length; browsers play it once the sizes are filled in.
  const wav = new Uint8Array(await res.arrayBuffer());
  const view = new DataView(wav.buffer);
  view.setUint32(4, wav.length - 8, true);
  view.setUint32(40, wav.length - 44, true);
  return URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
}
