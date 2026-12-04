import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import type { Pool } from "pg";
import { readFileSync } from "node:fs";
import { prepareTestDatabase, startTestServer, type TestServer } from "./test-server.js";

/**
 * Contracts of the HTTP interface the admin web sees: error format, account, key and admin routes, cookies, headers
 * and the pass-through to the voice server. Against a real database (DATABASE_URL), skipped without one. Written
 * before the move from Express to Fastify and green against both.
 *
 * Where the two differ on purpose (body of a broken JSON request, unknown routes), only the status is checked.
 */

const databaseUrl = process.env.DATABASE_URL;
const DOMAIN = "sprachassistent-contract.invalid";

/** Stand-in for the Rust voice server's internal routes. */
function fakeVoice(): Promise<{ server: Server; url: string; seen: Array<{ method: string; url: string; type: string; body: Buffer }> }> {
  const seen: Array<{ method: string; url: string; type: string; body: Buffer }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      seen.push({ method: req.method ?? "", url: req.url ?? "", type: String(req.headers["content-type"] ?? ""), body });
      if (req.url === "/v1/health") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ok: true, stt: false, voices: 0 }));
      } else if (req.url === "/internal/voices") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ voices: ["v1"] }));
      } else if (req.url?.endsWith("/speak")) {
        res
          .writeHead(200, { "content-type": "audio/wav", "x-sample-rate": "22050", "x-transcript": "hallo", "x-other": "no" })
          .end(Buffer.from([1, 2, 3, 4]));
      } else if (req.url === "/internal/transcribe") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ text: "erkannt", bytes: body.length }));
      } else if (req.url === "/internal/providers/test") {
        res.writeHead(422, { "content-type": "application/json" }).end(JSON.stringify({ code: "provider.failed", echo: JSON.parse(body.toString()) }));
      } else {
        res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ code: "not_found" }));
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}`, seen });
    }),
  );
}

/**
 * TRANSCRIBE_MAX_BYTES in admin.ts. Not imported: admin.ts loads env.ts, which reads VOICE_URL once, before the
 * contract test points it at the fake voice server.
 */
const TRANSCRIBE_MAX_BYTES = 12 * 1024 * 1024;

describe("upload limits", () => {
  it("lets nginx pass 12 MB to /v1/admin/transcribe and keeps 1 MB for the rest of /v1", () => {
    const conf = readFileSync(new URL("../../../deploy/nginx-instance.conf", import.meta.url), "utf8");
    const block = (head: string) => {
      const start = conf.indexOf(`${head} {`);
      assert.notEqual(start, -1, head);
      return conf.slice(start, conf.indexOf("\n  }", start));
    };
    const transcribe = block("location = /v1/admin/transcribe");
    assert.match(transcribe, /client_max_body_size 12m;/);
    assert.match(transcribe, /include \/etc\/nginx\/snippets\/sprachassistent-headers\.conf;/);
    assert.match(transcribe, /proxy_pass http:\/\/veit_\{\{INSTANCE_ID\}\}_api;/);
    assert.match(block("location /v1/"), /client_max_body_size 1m;/);
    const admin = readFileSync(new URL("./admin.ts", import.meta.url), "utf8");
    assert.match(admin, /export const TRANSCRIBE_MAX_BYTES = 12 \* 1024 \* 1024;/);
  });
});

describe("http contract", { skip: databaseUrl ? false : "DATABASE_URL is not set" }, () => {
  let server: TestServer;
  let pool: Pool;
  let voice: Awaited<ReturnType<typeof fakeVoice>>;
  const password = "Vertrag-Testkonto-2026-Kompass";
  const ids: Record<string, string> = {};
  let adminCookie = "";
  let memberCookie = "";

  before(async () => {
    process.env.NODE_ENV = "test";
    process.env.CREDENTIALS_KEY ??= "test-credentials-key-0123456789abcdef";
    voice = await fakeVoice();
    process.env.VOICE_URL = voice.url;
    pool = await prepareTestDatabase();
    await pool.query(`DELETE FROM users WHERE email LIKE $1`, [`%@${DOMAIN}`]);
    await pool.query(`UPDATE app_settings SET value = '0' WHERE key = 'account_verification'`);
    const hash = await bcrypt.hash(password, 4);
    for (const name of ["admin", "member", "fresh"]) {
      const row = await pool.query<{ id: string }>(
        `INSERT INTO users (email, first_name, last_name, password_hash, email_verified_at, is_admin)
         VALUES ($1, 'Test', $2, $3, ${name === "fresh" ? "NULL" : "NOW()"}, $4) RETURNING id::text`,
        [`${name}@${DOMAIN}`, name, hash, name === "admin"],
      );
      ids[name] = row.rows[0].id;
    }
    server = await startTestServer();
    adminCookie = await login("admin");
    memberCookie = await login("member");
  });

  after(async () => {
    await pool.query(`DELETE FROM users WHERE email LIKE $1`, [`%@${DOMAIN}`]);
    await pool.query(`UPDATE app_settings SET value = '0' WHERE key = 'account_verification'`);
    await pool.query(`UPDATE app_settings SET value = '' WHERE key = 'smtp_host'`);
    await server.close();
    await pool.end();
    if (voice.server.listening) voice.server.close();
  });

  async function login(name: string, headers: Record<string, string> = {}): Promise<string> {
    const res = await fetch(`${server.base}/v1/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ email: `${name}@${DOMAIN}`, password }),
    });
    assert.equal(res.status, 200);
    return (res.headers.get("set-cookie") ?? "").split(";")[0];
  }

  type Init = { cookie?: string; method?: string; body?: BodyInit; type?: string | null; headers?: Record<string, string> };
  function call(path: string, init: Init = {}) {
    const headers: Record<string, string> = { ...init.headers };
    if (init.type !== null) headers["Content-Type"] = init.type ?? "application/json";
    if (init.cookie) headers.Cookie = init.cookie;
    return fetch(`${server.base}${path}`, { method: init.method ?? "GET", headers, body: init.body, redirect: "manual" });
  }
  const json = (value: unknown) => JSON.stringify(value);
  const admin = (path: string, init: Init = {}) => call(`/v1/admin${path}`, { cookie: adminCookie, ...init });
  const member = (path: string, init: Init = {}) => call(`/v1/admin${path}`, { cookie: memberCookie, ...init });

  it("answers ready, security headers and unknown routes", async () => {
    const ready = await call("/v1/ready");
    assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { ok: true });
    assert.equal(ready.headers.get("x-content-type-options"), "nosniff");
    assert.equal(ready.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(ready.headers.get("access-control-allow-origin"), null);
    assert.equal((await call("/v1/gibt-es-nicht")).status, 404);
  });

  it("keeps the session cookie and the account routes", async () => {
    assert.deepEqual(await (await call("/v1/auth/session")).json(), { user: null });

    const wrong = await call("/v1/auth/login", { method: "POST", body: json({ email: `admin@${DOMAIN}`, password: "falsch" }) });
    assert.equal(wrong.status, 401);
    const wrongBody = (await wrong.json()) as { error: string; code: string };
    assert.equal(wrongBody.error, wrongBody.code);
    assert.match(wrongBody.code, /^auth\./);

    const res = await call("/v1/auth/login", {
      method: "POST",
      body: json({ email: `member@${DOMAIN}`, password }),
      headers: { "X-Forwarded-For": "203.0.113.9" },
    });
    assert.equal(res.status, 200);
    const cookie = res.headers.get("set-cookie") ?? "";
    assert.match(cookie, /^spa_session=[^;]+; /);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//);
    const body = (await res.json()) as { mfa_required: boolean; user: { email: string; is_admin: boolean; verification_required: boolean } };
    assert.equal(body.mfa_required, false);
    assert.equal(body.user.email, `member@${DOMAIN}`);
    assert.equal(body.user.is_admin, false);
    assert.equal(body.user.verification_required, false);

    const session = cookie.split(";")[0];
    const me = (await (await call("/v1/me", { cookie: session })).json()) as { is_admin: boolean; email: string };
    assert.equal(me.email, `member@${DOMAIN}`);
    assert.equal(me.is_admin, false);
    const sessions = (await (await call("/v1/me/sessions", { cookie: session })).json()) as {
      sessions: Array<{ ip_address: string | null; is_current: boolean }>;
    };
    assert.equal(sessions.sessions.find((s) => s.is_current)?.ip_address, "203.0.113.9");

    const adminSession = (await (await call("/v1/auth/session", { cookie: adminCookie })).json()) as { user: { is_admin: boolean } };
    assert.equal(adminSession.user.is_admin, true);

    const out = await call("/v1/auth/logout", { method: "POST", cookie: session });
    assert.equal(out.status, 200);
    assert.deepEqual(await out.json(), { ok: true });
    assert.match(out.headers.get("set-cookie") ?? "", /^spa_session=; .*Expires=Thu, 01 Jan 1970 00:00:00 GMT/i);
    const unauth = await call("/v1/me", { cookie: session });
    assert.equal(unauth.status, 401);
    assert.deepEqual(await unauth.json(), { error: "auth.unauthenticated", code: "auth.unauthenticated" });
  });

  it("holds back unverified accounts while verification is on", async () => {
    const fresh = await login("fresh");
    assert.equal((await call("/v1/admin/devices", { cookie: fresh })).status, 200);
    await pool.query(`UPDATE app_settings SET value = '1' WHERE key = 'account_verification'`);
    try {
      const blocked = await call("/v1/admin/devices", { cookie: fresh });
      assert.equal(blocked.status, 403);
      assert.deepEqual(await blocked.json(), { error: "auth.email_not_verified", code: "auth.email_not_verified" });
      assert.equal((await call("/v1/me", { cookie: fresh })).status, 403);
      assert.equal((await call("/v1/me/api-keys", { cookie: fresh })).status, 403);
      const session = (await (await call("/v1/auth/session", { cookie: fresh })).json()) as { user: { verification_required: boolean } };
      assert.equal(session.user.verification_required, true);
      assert.equal((await call("/v1/ready")).status, 200);
      assert.equal((await call("/v1/admin/devices", { cookie: memberCookie })).status, 200);
      assert.equal((await call("/v1/admin/devices")).status, 401);
      assert.equal((await call("/v1/auth/logout", { method: "POST", cookie: fresh })).status, 200);
    } finally {
      await pool.query(`UPDATE app_settings SET value = '0' WHERE key = 'account_verification'`);
    }
  });

  it("guards the admin area", async () => {
    const anonymous = await call("/v1/admin/devices");
    assert.equal(anonymous.status, 401);
    assert.deepEqual(await anonymous.json(), { error: "auth.unauthenticated", code: "auth.unauthenticated" });
    for (const path of ["/users", "/settings"]) {
      const res = await member(path);
      assert.equal(res.status, 403, path);
      assert.deepEqual(await res.json(), { error: "auth.admin_required", code: "auth.admin_required" });
    }
    assert.equal((await member("/providers")).status, 200);
  });

  it("reads JSON bodies like before", async () => {
    // Broken JSON is refused (the body of that answer differs between Express and Fastify).
    const broken = await admin("/devices", { method: "POST", body: "{nicht json" });
    assert.equal(broken.status, 400);

    const text = await admin("/devices", { method: "POST", body: "name=x", type: "text/plain" });
    assert.equal(text.status, 400);
    const textBody = (await text.json()) as { code: string; fields: string[] };
    assert.equal(textBody.code, "validation");
    assert.deepEqual(textBody.fields, ["name", "voice"]);

    const empty = await admin("/devices", { method: "POST" });
    assert.equal(empty.status, 400);
    const emptyBody = (await empty.json()) as { code: string; detail: string; fields: string[] };
    assert.equal(emptyBody.code, "validation");
    assert.deepEqual(emptyBody.fields, ["name", "voice"]);
    assert.equal(typeof emptyBody.detail, "string");

    assert.equal((await admin("/providers/kein-uuid", { method: "PUT", body: json({}) })).status, 400);
  });

  it("manages users and verification as admin", async () => {
    const list = (await (await admin("/users")).json()) as {
      users: Array<{ id: string; email: string; is_admin: boolean; email_verified_at: string | null; created_at: string }>;
      verification_required: boolean;
    };
    assert.equal(list.verification_required, false);
    const fresh = list.users.find((u) => u.email === `fresh@${DOMAIN}`);
    assert.ok(fresh);
    assert.equal(typeof fresh.id, "string");
    assert.equal(fresh.email_verified_at, null);
    assert.match(fresh.created_at, /^\d{4}-\d\d-\d\dT/);
    assert.deepEqual(Object.keys(fresh).sort(), ["created_at", "email", "email_verified_at", "first_name", "id", "is_admin", "last_name"]);

    const bad = await admin("/users/verification", { method: "PUT", body: json({ enabled: "ja" }) });
    assert.equal(bad.status, 400);
    assert.deepEqual(((await bad.json()) as { fields: string[] }).fields, ["enabled"]);
    const on = await admin("/users/verification", { method: "PUT", body: json({ enabled: true }) });
    assert.deepEqual(await on.json(), { verification_required: true });
    const off = await admin("/users/verification", { method: "PUT", body: json({ enabled: false }) });
    assert.deepEqual(await off.json(), { verification_required: false });

    const approved = (await (await admin(`/users/${ids.fresh}/approve`, { method: "POST" })).json()) as { email_verified_at: string };
    assert.match(approved.email_verified_at, /^\d{4}-/);
    const missing = await admin("/users/999999999/approve", { method: "POST" });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { code: "auth.user_not_found" });
    assert.equal((await admin("/users/abc/approve", { method: "POST" })).status, 400);

    const self = await admin(`/users/${ids.admin}`, { method: "DELETE" });
    assert.equal(self.status, 400);
    assert.deepEqual(await self.json(), { code: "account.delete_self" });

    const mail = await admin("/settings/test-mail", { method: "POST" });
    assert.equal(mail.status, 400);
    assert.deepEqual(await mail.json(), { code: "settings.smtp_missing" });
  });

  it("lists and saves settings, secrets masked", async () => {
    const list = (await (await admin("/settings")).json()) as { settings: Record<string, unknown> };
    for (const key of ["smtp_host", "smtp_password", "google_oauth_client_id", "google_oauth_client_secret", "stt_model", "stt_threads", "tts_threads"]) {
      assert.ok(key in list.settings, key);
    }
    assert.ok(!("api_key_pepper" in list.settings));
    assert.ok(!("account_verification" in list.settings));

    const saved = await admin("/settings", { method: "PUT", body: json({ smtp_host: " mail.example ", smtp_password: "geheim-1234" }) });
    assert.equal(saved.status, 200);
    const stored = await pool.query<{ key: string; value: string }>(
      `SELECT key, value FROM app_settings WHERE key IN ('smtp_host', 'smtp_password') ORDER BY key`,
    );
    assert.equal(stored.rows[0].value, "mail.example");
    assert.match(stored.rows[1].value, /^enc1:/);
    const secret = await admin("/settings/smtp_password/secret");
    assert.equal(secret.headers.get("cache-control"), "no-store");
    assert.deepEqual(await secret.json(), { value: "geheim-1234" });

    const unknown = await admin("/settings", { method: "PUT", body: json({ api_key_pepper: "x" }) });
    assert.equal(unknown.status, 400);
    assert.equal(((await unknown.json()) as { code: string }).code, "settings.unknown_key");
    assert.equal((await admin("/settings/smtp_host/secret")).status, 404);
    await admin("/settings", { method: "PUT", body: json({ smtp_host: "", smtp_password: null }) });
  });

  it("keeps providers per user with encrypted keys", async () => {
    const created = await admin("/providers", {
      method: "POST",
      body: json({ name: "Test", base_url: "https://llm.example/v1", api_key: "sk-test-123456789", model: "m1", priority: "5" }),
    });
    assert.equal(created.status, 201);
    const provider = (await created.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(provider).sort(), [
      "api_key_hint", "api_key_set", "base_url", "enabled", "id", "model", "name", "nudge_tools", "priority",
    ]);
    assert.equal(provider.api_key_set, true);
    assert.equal(provider.api_key_hint, "…6789");
    assert.equal(provider.priority, 5);
    const id = String(provider.id);
    const raw = await pool.query<{ api_key: string }>(`SELECT api_key FROM llm_providers WHERE id = $1`, [id]);
    assert.match(raw.rows[0].api_key, /^enc1:/);

    const key = await admin(`/providers/${id}/key`);
    assert.equal(key.headers.get("cache-control"), "no-store");
    assert.deepEqual(await key.json(), { key: "sk-test-123456789" });

    const kept = (await (
      await admin(`/providers/${id}`, { method: "PUT", body: json({ name: "Neu", base_url: "https://llm.example/v1", model: "m2" }) })
    ).json()) as { name: string; api_key_hint: string; priority: number; enabled: boolean };
    assert.equal(kept.name, "Neu");
    assert.equal(kept.api_key_hint, "…6789");
    assert.equal(kept.priority, 0);

    const foreign = await member(`/providers/${id}/key`);
    assert.equal(foreign.status, 404);
    assert.deepEqual(await foreign.json(), { code: "provider.not_found" });
    const memberList = (await (await member("/providers")).json()) as { providers: unknown[] };
    assert.ok(!JSON.stringify(memberList).includes(id));
    const choices = (await (await admin("/provider-choices")).json()) as { providers: Array<{ id: string; name: string }> };
    assert.deepEqual(Object.keys(choices.providers[0]).sort(), ["id", "name"]);

    const tested = await admin("/providers/test", {
      method: "POST",
      body: json({ id, name: "Neu", base_url: "https://llm.example/v1", model: "m2" }),
    });
    assert.equal(tested.status, 422);
    const echo = (await tested.json()) as { code: string; echo: Record<string, unknown> };
    assert.equal(echo.code, "provider.failed");
    assert.deepEqual(echo.echo, { id, name: "Neu", base_url: "https://llm.example/v1", model: "m2", api_key: "" });
    assert.equal((await member("/providers/test", { method: "POST", body: json({ id, name: "x", base_url: "https://a.example", model: "m" }) })).status, 404);

    assert.equal((await admin(`/providers/${id}`, { method: "DELETE" })).status, 204);
    const gone = await admin(`/providers/${id}`, { method: "DELETE" });
    assert.equal(gone.status, 404);
    assert.deepEqual(await gone.json(), { code: "provider.not_found" });
  });

  it("keeps devices, their memory and runs per user", async () => {
    const created = await admin("/devices", { method: "POST", body: json({ name: "Kurt", voice: "v1", speed: "1.2" }) });
    assert.equal(created.status, 201);
    const device = (await created.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(device).sort(), [
      "busy_phrase", "created_at", "id", "max_iterations", "name", "persona", "provider_id", "speed", "still_busy_phrase", "tools_enabled", "voice",
    ]);
    assert.equal(device.busy_phrase, "Einen Moment.");
    assert.equal(device.max_iterations, 6);
    const id = String(device.id);

    const list = (await (await admin("/devices")).json()) as { devices: Array<{ id: string }> };
    assert.ok(list.devices.some((d) => d.id === id));
    assert.ok(!JSON.stringify(await (await member("/devices")).json()).includes(id));

    const updated = await admin(`/devices/${id}`, { method: "PUT", body: json({ name: "Kurt 2", voice: "v1", persona: "nett" }) });
    assert.equal(((await updated.json()) as { name: string }).name, "Kurt 2");
    const foreign = await member(`/devices/${id}`, { method: "PUT", body: json({ name: "x", voice: "v1" }) });
    assert.equal(foreign.status, 404);
    assert.deepEqual(await foreign.json(), { code: "device.not_found" });
    const badProvider = await admin(`/devices/${id}`, {
      method: "PUT",
      body: json({ name: "x", voice: "v1", provider_id: "00000000-0000-4000-8000-000000000000" }),
    });
    assert.equal(badProvider.status, 404);
    assert.deepEqual(await badProvider.json(), { code: "provider.not_found" });

    const memory = (await (await admin(`/devices/${id}/memory`)).json()) as { context: string; messages: unknown[] };
    assert.equal(memory.context, "Neuer Chat, noch kein Gespräch. Nutzer: unbekannt. Thema: keins.");
    assert.deepEqual(memory.messages, []);
    await pool.query(`INSERT INTO device_messages (device_id, role, content) VALUES ($1, 'user', 'eins'), ($1, 'assistant', 'zwei')`, [id]);
    const withMessages = (await (await admin(`/devices/${id}/memory`)).json()) as {
      messages: Array<{ id: string; role: string; content: string; metadata: unknown; created_at: string }>;
    };
    assert.deepEqual(withMessages.messages.map((m) => m.content), ["eins", "zwei"]);
    assert.equal(typeof withMessages.messages[0].id, "string");
    assert.deepEqual(withMessages.messages[0].metadata, {});
    assert.equal((await admin(`/devices/${id}/messages/${withMessages.messages[0].id}`, { method: "DELETE" })).status, 204);

    const context = await admin(`/devices/${id}/context`, { method: "PUT", body: json({ context: " Nutzer: Veit " }) });
    assert.deepEqual(await context.json(), { context: "Nutzer: Veit" });
    assert.equal((await admin(`/devices/${id}/context`, { method: "PUT", body: json({ context: "x".repeat(501) }) })).status, 400);
    assert.equal((await admin(`/devices/${id}/memory?what=alles`, { method: "DELETE" })).status, 400);
    assert.equal((await admin(`/devices/${id}/memory?what=messages`, { method: "DELETE" })).status, 204);
    const cleared = (await (await admin(`/devices/${id}/memory`)).json()) as { context: string; messages: unknown[] };
    assert.equal(cleared.context, "Nutzer: Veit");
    assert.deepEqual(cleared.messages, []);
    assert.equal((await admin(`/devices/${id}/memory`, { method: "DELETE" })).status, 204);

    assert.deepEqual(await (await admin(`/devices/${id}/runs`)).json(), { runs: [] });
    const run = await admin("/runs/00000000-0000-4000-8000-000000000000");
    assert.equal(run.status, 404);
    assert.deepEqual(await run.json(), { code: "run.not_found" });

    // Keys of the chatbot (veit-framework api-keys): one chatbot each.
    const key = await call("/v1/me/api-keys", { cookie: adminCookie, method: "POST", body: json({ label: "ESP", permissions: ["device.talk"], all_resources: false, resources: [id] }) });
    assert.equal(key.status, 201);
    const keyBody = (await key.json()) as { key: string; api_key: { id: string; permissions: string[]; resources: string[]; all_resources: boolean } };
    assert.match(keyBody.key, /^spa_/);
    assert.deepEqual(keyBody.api_key.permissions, ["device.talk"]);
    assert.deepEqual(keyBody.api_key.resources, [id]);
    assert.equal(keyBody.api_key.all_resources, false);
    const two = await call("/v1/me/api-keys", { cookie: adminCookie, method: "POST", body: json({ label: "x", permissions: ["device.talk"], all_resources: false, resources: [id, id + "x"] }) });
    assert.equal(two.status, 400);
    assert.deepEqual(await two.json(), { error: "api_keys.one_device", code: "api_keys.one_device" });
    const foreignKey = await call("/v1/me/api-keys", {
      cookie: memberCookie,
      method: "POST",
      body: json({ label: "x", permissions: ["device.talk"], all_resources: false, resources: [id] }),
    });
    assert.equal(foreignKey.status, 400);
    assert.deepEqual(await foreignKey.json(), { error: "api_keys.resource_unknown", code: "api_keys.resource_unknown" });
    const keys = (await (await call("/v1/me/api-keys", { cookie: adminCookie })).json()) as { keys: Array<{ id: string }>; permissions: unknown };
    assert.ok(keys.keys.some((k) => k.id === keyBody.api_key.id));
    const revealed = await call(`/v1/me/api-keys/${keyBody.api_key.id}/key`, { cookie: adminCookie });
    assert.deepEqual(await revealed.json(), { key: keyBody.key });

    assert.equal((await member(`/devices/${id}`, { method: "DELETE" })).status, 404);
    assert.equal((await admin(`/devices/${id}`, { method: "DELETE" })).status, 204);
    const after = await pool.query<{ resources: string[] }>(`SELECT resources FROM user_api_keys WHERE id = $1`, [keyBody.api_key.id]);
    assert.deepEqual(after.rows[0].resources, []);
  });

  it("passes voice routes through to the voice server", async () => {
    const status = await admin("/status");
    assert.equal(status.status, 200);
    assert.deepEqual(await status.json(), { ok: true, stt: false, voices: 0 });
    assert.deepEqual(await (await member("/voices")).json(), { voices: ["v1"] });

    const device = (await (await admin("/devices", { method: "POST", body: json({ name: "Sprecher", voice: "v1" }) })).json()) as { id: string };
    const spoken = await admin(`/devices/${device.id}/speak`, { method: "POST", body: json({ text: " Hallo " }) });
    assert.equal(spoken.status, 200);
    assert.equal(spoken.headers.get("content-type"), "audio/wav");
    assert.equal(spoken.headers.get("x-sample-rate"), "22050");
    assert.equal(spoken.headers.get("x-transcript"), "hallo");
    assert.equal(spoken.headers.get("x-other"), null);
    assert.deepEqual([...new Uint8Array(await spoken.arrayBuffer())], [1, 2, 3, 4]);
    const forwarded = voice.seen.at(-1)!;
    assert.equal(forwarded.url, `/internal/devices/${device.id}/speak`);
    assert.equal(forwarded.type, "application/json");
    assert.deepEqual(JSON.parse(forwarded.body.toString()), { text: "Hallo" });
    assert.equal((await admin(`/devices/${device.id}/speak`, { method: "POST", body: json({ text: "" }) })).status, 400);
    assert.equal((await member(`/devices/${device.id}/speak`, { method: "POST", body: json({ text: "x" }) })).status, 404);

    const wav = Buffer.alloc(2 * 1024 * 1024, 7);
    const heard = await admin("/transcribe", { method: "POST", body: wav, type: "audio/wav" });
    assert.equal(heard.status, 200);
    assert.deepEqual(await heard.json(), { text: "erkannt", bytes: wav.length });
    assert.equal(voice.seen.at(-1)!.type, "audio/wav");
    const largest = Buffer.alloc(TRANSCRIBE_MAX_BYTES, 7);
    const big = await admin("/transcribe", { method: "POST", body: largest, type: "audio/wav" });
    assert.equal(big.status, 200);
    assert.deepEqual(await big.json(), { text: "erkannt", bytes: largest.length });
    const tooBig = await admin("/transcribe", { method: "POST", body: Buffer.alloc(TRANSCRIBE_MAX_BYTES + 1, 7), type: "audio/wav" });
    assert.equal(tooBig.status, 413);
    const octets = await admin("/transcribe", { method: "POST", body: Buffer.from([1, 2]), type: "application/octet-stream" });
    assert.deepEqual(await octets.json(), { text: "erkannt", bytes: 2 });
    for (const init of [{ body: Buffer.alloc(0), type: "audio/wav" }, { body: json({ a: 1 }) }]) {
      const none = await admin("/transcribe", { method: "POST", ...init });
      assert.equal(none.status, 400);
      assert.deepEqual(await none.json(), { code: "speech.no_audio" });
    }
    assert.equal((await admin(`/devices/${device.id}`, { method: "DELETE" })).status, 204);
  });

  it("keeps tool servers and native tool policies", async () => {
    const created = await admin("/mcp", { method: "POST", body: json({ name: "Kalender", preset: "calendar", auth_type: "bearer", secret: "tok-1" }) });
    assert.equal(created.status, 201);
    const server = (await created.json()) as Record<string, unknown>;
    assert.equal(server.url, "https://calendarmcp.googleapis.com/mcp/v1");
    assert.equal(server.auth_type, "oauth");
    assert.equal(server.secret_set, true);
    assert.equal(server.oauth_set, false);
    assert.equal(server.status, "unknown");
    const id = String(server.id);
    const raw = await pool.query<{ secret_enc: string }>(`SELECT secret_enc FROM mcp_servers WHERE id = $1`, [id]);
    assert.match(raw.rows[0].secret_enc, /^enc1:/);

    const list = (await (await admin("/mcp")).json()) as { servers: Array<{ id: string }>; tools: unknown[] };
    assert.ok(list.servers.some((s) => s.id === id));
    assert.deepEqual((await (await member("/mcp")).json()) as unknown, { servers: [], tools: [] });

    const updated = await admin(`/mcp/${id}`, { method: "PUT", body: json({ name: "Kalender 2", preset: "calendar", url: "https://x.example/mcp", auth_type: "oauth" }) });
    const updatedBody = (await updated.json()) as { name: string; secret_set: boolean; url: string };
    assert.equal(updatedBody.name, "Kalender 2");
    assert.equal(updatedBody.secret_set, true);
    assert.equal(updatedBody.url, "https://x.example/mcp");
    assert.equal((await member(`/mcp/${id}`, { method: "PUT", body: json({ name: "x" }) })).status, 404);

    await pool.query(`INSERT INTO mcp_tools (server_id, name) VALUES ($1, 'termine')`, [id]);
    const tool = await admin(`/mcp/${id}/tools/termine`, { method: "PUT", body: json({ enabled: false, effect: "confirm" }) });
    assert.deepEqual(await tool.json(), { server_id: id, name: "termine", description: "", enabled: false, effect: "confirm", present: true });
    const noTool = await admin(`/mcp/${id}/tools/gibtsnicht`, { method: "PUT", body: json({ enabled: true, effect: "auto" }) });
    assert.equal(noTool.status, 404);
    assert.deepEqual(await noTool.json(), { code: "tool.not_found" });

    assert.deepEqual(await (await admin("/tools/native")).json(), { tools: [{ name: "web_research", effect: "auto", enabled: true }] });
    const policy = await admin("/tools/native/web_research", { method: "PUT", body: json({ enabled: false, effect: "deny" }) });
    assert.deepEqual(await policy.json(), { name: "web_research", effect: "deny", enabled: false });
    assert.deepEqual(await (await admin("/tools/native")).json(), { tools: [{ name: "web_research", effect: "deny", enabled: false }] });
    assert.equal((await admin("/tools/native/fetch_url", { method: "PUT", body: json({ enabled: true, effect: "auto" }) })).status, 400);

    // OAuth: the browser navigates here; without client id and secret it goes back to the page.
    const start = await admin(`/mcp/${id}/oauth/start`);
    assert.equal(start.status, 302);
    assert.equal(start.headers.get("location"), "/werkzeuge?oauth=error&code=mcp.oauth_not_configured");
    const callback = await admin("/mcp/oauth/callback?state=x&code=y");
    assert.equal(callback.status, 302);
    assert.equal(callback.headers.get("location"), "/werkzeuge?oauth=error");

    const discover = await member(`/mcp/${id}/discover`, { method: "POST" });
    assert.equal(discover.status, 404);
    assert.deepEqual(await discover.json(), { code: "mcp.not_found" });
    assert.equal((await admin(`/mcp/${id}`, { method: "DELETE" })).status, 204);
    assert.equal((await admin(`/mcp/${id}`, { method: "DELETE" })).status, 404);
  });

  it("reports an unreachable voice server", async () => {
    const closed = new Promise<void>((resolve) => voice.server.close(() => resolve()));
    voice.server.closeAllConnections();
    await closed;
    const res = await admin("/status");
    assert.equal(res.status, 502);
    assert.deepEqual(await res.json(), { code: "voice.unreachable" });
  });
});
