import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from "fastify";
import { z } from "zod";
import { registerFastifyAppSettings } from "@veit/app-settings/fastify";
import { getAuthUser } from "@veit/auth-server/fastify";
import {
  approveAccount,
  isAdmin,
  listAccounts,
  removeAccount,
  sendResetLink,
  sendSmtpTestMail,
  setVerificationRequired,
  verificationRequired,
} from "./accounts.js";
import { pool } from "./db/client.js";
import { field, HttpError, parse, toVoice, toVoiceBuffer } from "./http.js";
import { registerMcpRoutes } from "./mcp.js";
import { credentialsBox, openSecret } from "./secrets.js";
import { ADMIN_SETTING_KEYS, appSettings } from "./settings.js";

/** Signed-in area. Settings are admin-only. Providers, devices and tools belong to the session user. */

const uuid = z.string().uuid();

async function ownerId(req: FastifyRequest): Promise<string | number> {
  const user = getAuthUser(req);
  if (!user) throw new HttpError(401, "auth.unauthenticated");
  return user.id;
}

/** 404 for a device that belongs to someone else, so one user cannot read another's memory. */
async function ownedDevice(req: FastifyRequest, id: string): Promise<string> {
  const row = await pool.query(`SELECT 1 FROM devices WHERE id = $1 AND user_id = $2`, [id, await ownerId(req)]);
  if (!row.rows[0]) throw new HttpError(404, "device.not_found");
  return id;
}

/** 404 for a provider that belongs to someone else. Null stays null (the device then uses its owner's list). */
async function ownedProvider(req: FastifyRequest, id: string | null): Promise<string | null> {
  if (!id) return null;
  const row = await pool.query(`SELECT 1 FROM llm_providers WHERE id = $1 AND user_id = $2`, [id, await ownerId(req)]);
  if (!row.rows[0]) throw new HttpError(404, "provider.not_found");
  return id;
}

const providerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  base_url: z.string().trim().url(),
  /** Empty keeps the stored key. */
  api_key: z.string().trim().default(""),
  model: z.string().trim().min(1).max(120),
  enabled: z.boolean().default(true),
  priority: z.coerce.number().int().default(0),
  nudge_tools: z.boolean().default(false),
});

const providerDraftSchema = providerSchema.pick({ name: true, base_url: true, api_key: true, model: true }).extend({
  id: uuid.nullable().default(null),
});

const deviceSchema = z.object({
  name: z.string().trim().min(1).max(80),
  voice: z.string().trim().min(1),
  speed: z.coerce.number().min(0.5).max(2).default(1),
  persona: z.string().max(8000).default(""),
  provider_id: uuid.nullable().default(null),
  max_iterations: z.coerce.number().int().min(1).max(20).default(6),
  busy_phrase: z.string().trim().min(1).max(200).default("Einen Moment."),
  still_busy_phrase: z.string().trim().min(1).max(200).default("Ich bin noch dran."),
  tools_enabled: z.boolean().default(true),
});

const DEVICE_COLUMNS = `id, name, voice, speed, persona, provider_id, max_iterations, busy_phrase,
  still_busy_phrase, tools_enabled, created_at`;

/** Same limit as CONTEXT_CHARS in src/context.rs. */
const CONTEXT_CHARS = 500;

/** Largest recording for /v1/admin/transcribe: MAX_UPLOAD in src/api.rs, client_max_body_size in deploy/nginx-instance.conf. */
export const TRANSCRIBE_MAX_BYTES = 12 * 1024 * 1024;

function keyHint(key: string): string {
  return key.length > 8 ? `…${key.slice(-4)}` : "";
}

function publicProvider(row: { api_key: string; id: string; name: string; base_url: string; model: string; enabled: boolean; priority: number; nudge_tools: boolean }) {
  const key = openSecret(row.api_key);
  return {
    id: row.id,
    name: row.name,
    base_url: row.base_url,
    model: row.model,
    enabled: row.enabled,
    priority: row.priority,
    nudge_tools: row.nudge_tools,
    api_key_set: row.api_key !== "",
    api_key_hint: keyHint(key),
  };
}

/** Signed-in users only: 401 { code: auth.unauthenticated }. */
export const requireUser: preHandlerAsyncHookHandler = async (req, reply) => {
  if (!getAuthUser(req)) return reply.status(401).send({ code: "auth.unauthenticated" });
};

/** Signed-in admins only: 401 { code: auth.unauthenticated }, 403 { code: admin.required }. */
export const requireAdmin: preHandlerAsyncHookHandler = async (req, reply) => {
  const user = getAuthUser(req);
  if (!user) return reply.status(401).send({ code: "auth.unauthenticated" });
  if (!(await isAdmin(user.id))) return reply.status(403).send({ code: "admin.required" });
};

type Params = Record<string, string | undefined>;
const param = (req: FastifyRequest, name: string) => (req.params as Params)[name];

/** The admin area under {prefix}/admin. */
export function registerAdminRoutes(app: FastifyInstance, prefix: string): void {
  const base = `${prefix}/admin`;
  const signedIn = { preHandler: requireUser };
  const admin = { preHandler: requireAdmin };

  app.get(`${base}/status`, signedIn, (_req, reply) => toVoice(reply, "/v1/health"));
  app.get(`${base}/voices`, signedIn, (_req, reply) => toVoice(reply, "/internal/voices"));

  const userIdParam = z.string().regex(/^\d+$/);
  const userIdOf = (req: FastifyRequest) => parse(userIdParam, param(req, "id"));

  app.get(`${base}/users`, admin, async () => ({
    users: await listAccounts(),
    verification_required: await verificationRequired(),
  }));
  app.put(`${base}/users/verification`, admin, async (req) => {
    const body = parse(z.object({ enabled: z.boolean() }), req.body);
    await setVerificationRequired(body.enabled);
    return { verification_required: await verificationRequired() };
  });
  app.post(`${base}/users/:id/approve`, admin, async (req) => approveAccount(userIdOf(req)));
  app.post(`${base}/users/:id/password-reset`, admin, async (req) => {
    await sendResetLink(userIdOf(req), req);
    return { ok: true };
  });
  app.delete(`${base}/users/:id`, admin, async (req, reply) => {
    const actor = getAuthUser(req);
    if (!actor) throw new HttpError(401, "auth.unauthenticated");
    await removeAccount(actor.id, userIdOf(req));
    return reply.status(204).send();
  });

  // Test mail with the saved SMTP settings to the signed-in admin (button in the e-mail group).
  app.post(`${base}/settings/test-mail`, admin, async (req) => {
    const actor = getAuthUser(req);
    if (!actor) throw new HttpError(401, "auth.unauthenticated");
    await sendSmtpTestMail(actor.email);
    return { ok: true };
  });

  // GET/PUT /settings and GET /settings/:key/secret (masked list, reveal of a stored password, null deletes a secret).
  registerFastifyAppSettings(app, {
    settings: appSettings,
    keys: ADMIN_SETTING_KEYS,
    prefix: `${base}/settings`,
    guard: requireAdmin,
  });

  // ---------------------------------------------------------------- AI providers

  app.get(`${base}/providers`, signedIn, async (req) => {
    const rows = await pool.query(
      `SELECT id, name, base_url, model, enabled, priority, nudge_tools, api_key
       FROM llm_providers WHERE user_id = $1 ORDER BY priority, name`,
      [await ownerId(req)],
    );
    return { providers: rows.rows.map(publicProvider) };
  });
  app.post(`${base}/providers`, signedIn, async (req, reply) => {
    const p = parse(providerSchema, req.body);
    const row = await pool.query(
      `INSERT INTO llm_providers (user_id, name, base_url, api_key, model, enabled, priority, nudge_tools)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, name, base_url, model, enabled, priority, nudge_tools, api_key`,
      [await ownerId(req), p.name, p.base_url, credentialsBox.encrypt(p.api_key), p.model, p.enabled, p.priority, p.nudge_tools],
    );
    return reply.status(201).send(publicProvider(row.rows[0]));
  });
  app.put(`${base}/providers/:id`, signedIn, async (req) => {
    const id = await ownedProvider(req, parse(uuid, param(req, "id")));
    const p = parse(providerSchema, req.body);
    const row = await pool.query(
      `UPDATE llm_providers SET name = $2, base_url = $3,
         api_key = CASE WHEN $4 = '' THEN api_key ELSE $4 END,
         model = $5, enabled = $6, priority = $7, nudge_tools = $8
       WHERE id = $1 AND user_id = $9
       RETURNING id, name, base_url, model, enabled, priority, nudge_tools, api_key`,
      [id, p.name, p.base_url, credentialsBox.encrypt(p.api_key), p.model, p.enabled, p.priority, p.nudge_tools, await ownerId(req)],
    );
    if (!row.rows[0]) throw new HttpError(404, "provider.not_found");
    return publicProvider(row.rows[0]);
  });
  app.delete(`${base}/providers/:id`, signedIn, async (req, reply) => {
    const result = await pool.query(`DELETE FROM llm_providers WHERE id = $1 AND user_id = $2`, [
      await ownedProvider(req, parse(uuid, param(req, "id"))),
      await ownerId(req),
    ]);
    if (result.rowCount === 0) throw new HttpError(404, "provider.not_found");
    return reply.status(204).send();
  });
  // The stored key, to show and copy it in the edit dialog.
  app.get(`${base}/providers/:id/key`, signedIn, async (req, reply) => {
    const row = await pool.query<{ api_key: string }>(`SELECT api_key FROM llm_providers WHERE id = $1 AND user_id = $2`, [
      await ownedProvider(req, parse(uuid, param(req, "id"))),
      await ownerId(req),
    ]);
    if (!row.rows[0]) throw new HttpError(404, "provider.not_found");
    const key = openSecret(row.rows[0].api_key);
    if (row.rows[0].api_key !== "" && !key) throw new HttpError(500, "secrets.key_missing");
    return reply.header("Cache-Control", "no-store").send({ key });
  });
  // Tests what the edit dialog shows, saved or not. An empty key uses the one stored under id.
  for (const kind of ["test", "tool-test"]) {
    app.post(`${base}/providers/${kind}`, signedIn, async (req, reply) => {
      const draft = parse(providerDraftSchema, req.body);
      const id = await ownedProvider(req, draft.id);
      return toVoice(reply, `/internal/providers/${kind}`, {
        method: "POST",
        body: { id, name: draft.name, base_url: draft.base_url, model: draft.model, api_key: draft.api_key },
      });
    });
  }

  app.get(`${base}/provider-choices`, signedIn, async (req) => {
    const rows = await pool.query(`SELECT id, name FROM llm_providers WHERE user_id = $1 ORDER BY priority, name`, [
      await ownerId(req),
    ]);
    return { providers: rows.rows };
  });

  // ---------------------------------------------------------------- devices

  app.get(`${base}/devices`, signedIn, async (req) => {
    const rows = await pool.query(`SELECT ${DEVICE_COLUMNS} FROM devices WHERE user_id = $1 ORDER BY created_at`, [
      await ownerId(req),
    ]);
    return { devices: rows.rows };
  });
  app.post(`${base}/devices`, signedIn, async (req, reply) => {
    const d = parse(deviceSchema, req.body);
    const providerId = await ownedProvider(req, d.provider_id);
    const row = await pool.query(
      `INSERT INTO devices (user_id, name, voice, speed, persona, provider_id,
          max_iterations, busy_phrase, still_busy_phrase, tools_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${DEVICE_COLUMNS}`,
      [
        await ownerId(req),
        d.name,
        d.voice,
        d.speed,
        d.persona,
        providerId,
        d.max_iterations,
        d.busy_phrase,
        d.still_busy_phrase,
        d.tools_enabled,
      ],
    );
    return reply.status(201).send(row.rows[0]);
  });
  app.put(`${base}/devices/:id`, signedIn, async (req) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const d = parse(deviceSchema, req.body);
    const providerId = await ownedProvider(req, d.provider_id);
    const row = await pool.query(
      `UPDATE devices SET name = $2, voice = $3, speed = $4, persona = $5, provider_id = $6,
         max_iterations = $7, busy_phrase = $8, still_busy_phrase = $9, tools_enabled = $10
       WHERE id = $1 AND user_id = $11 RETURNING ${DEVICE_COLUMNS}`,
      [
        id,
        d.name,
        d.voice,
        d.speed,
        d.persona,
        providerId,
        d.max_iterations,
        d.busy_phrase,
        d.still_busy_phrase,
        d.tools_enabled,
        await ownerId(req),
      ],
    );
    if (!row.rows[0]) throw new HttpError(404, "device.not_found");
    return row.rows[0];
  });
  app.delete(`${base}/devices/:id`, signedIn, async (req, reply) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const owner = await ownerId(req);
    await pool.query(`DELETE FROM devices WHERE id = $1 AND user_id = $2`, [id, owner]);
    await pool.query(`UPDATE user_api_keys SET resources = array_remove(resources, $1) WHERE user_id = $2`, [id, owner]);
    return reply.status(204).send();
  });

  app.post(`${base}/devices/:id/chat`, signedIn, async (req, reply) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    return toVoice(reply, `/internal/devices/${id}/chat`, {
      method: "POST",
      body: { text: parse(z.string().trim().min(1), field(req, "text")) },
    });
  });
  // A WAV recording (audio/wav, audio/wave or application/octet-stream, http.ts) up to 12 MB, like nginx
  // (deploy/nginx-instance.conf) and the voice server (MAX_UPLOAD in src/api.rs).
  app.post(`${base}/transcribe`, { ...signedIn, bodyLimit: TRANSCRIBE_MAX_BYTES }, async (req, reply) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, "speech.no_audio");
    return toVoiceBuffer(reply, "/internal/transcribe", req.body, "audio/wav");
  });
  app.post(`${base}/devices/:id/speak`, signedIn, async (req, reply) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    return toVoice(reply, `/internal/devices/${id}/speak`, {
      method: "POST",
      body: { text: parse(z.string().trim().min(1), field(req, "text")) },
    });
  });
  app.get(`${base}/devices/:id/runs`, signedIn, async (req) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const rows = await pool.query(
      `SELECT id, channel, status, user_text, final_text, iterations, input_tokens, output_tokens, error, started_at, finished_at
       FROM agent_runs WHERE device_id = $1 ORDER BY started_at DESC LIMIT 20`,
      [id],
    );
    return { runs: rows.rows };
  });
  app.get(`${base}/runs/:id`, signedIn, async (req) => {
    const runId = parse(uuid, param(req, "id"));
    const run = await pool.query(
      `SELECT r.id FROM agent_runs r JOIN devices d ON d.id = r.device_id
       WHERE r.id = $1 AND d.user_id = $2`,
      [runId, await ownerId(req)],
    );
    if (!run.rows[0]) throw new HttpError(404, "run.not_found");
    const steps = await pool.query(
      `SELECT seq, kind, name, payload, duration_ms, error FROM agent_run_steps WHERE run_id = $1 ORDER BY seq`,
      [runId],
    );
    return { steps: steps.rows };
  });

  // ---------------------------------------------------------------- memory of a device

  app.get(`${base}/devices/:id/memory`, signedIn, async (req) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const device = await pool.query(`SELECT context FROM devices WHERE id = $1`, [id]);
    const messages = await pool.query(
      `SELECT id::text, role, content, metadata, created_at FROM device_messages WHERE device_id = $1 ORDER BY id DESC LIMIT 50`,
      [id],
    );
    return { context: device.rows[0]?.context ?? "", messages: messages.rows.reverse() };
  });
  app.delete(`${base}/devices/:id/memory`, signedIn, async (req, reply) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const what = parse(z.enum(["context", "messages", "all"]).default("all"), (req.query as Params).what);
    if (what !== "messages") await pool.query(`UPDATE devices SET context = DEFAULT WHERE id = $1`, [id]);
    if (what !== "context") await pool.query(`DELETE FROM device_messages WHERE device_id = $1`, [id]);
    return reply.status(204).send();
  });
  app.put(`${base}/devices/:id/context`, signedIn, async (req) => {
    const id = await ownedDevice(req, parse(uuid, param(req, "id")));
    const context = parse(z.string().trim().max(CONTEXT_CHARS), field(req, "context"));
    await pool.query(`UPDATE devices SET context = $2 WHERE id = $1`, [id, context]);
    return { context };
  });

  app.delete(`${base}/devices/:id/messages/:messageId`, signedIn, async (req, reply) => {
    await pool.query(`DELETE FROM device_messages WHERE device_id = $1 AND id = $2`, [
      await ownedDevice(req, parse(uuid, param(req, "id"))),
      parse(z.coerce.number().int(), param(req, "messageId")),
    ]);
    return reply.status(204).send();
  });

  registerMcpRoutes(app, base, signedIn);
}
