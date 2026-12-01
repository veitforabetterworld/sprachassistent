import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { bigintText } from "./columns.js";
import { users } from "./framework-tables.js";

/**
 * Tables of sprachassistent (drizzle). Change them here, then `pnpm --filter @sprachassistent/api db:generate`; the
 * new migration lands in apps/api/drizzle and runs at deploy through veit-db-migrate. The voice server (src/store.rs)
 * reads and writes the same tables with SQL.
 *
 * Keys, checks and indexes carry the names Postgres gave them for the former hand-written SQL (db/migrations 0001,
 * 0002), so existing and new databases are the same and later migrations meet the same names on both.
 */

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const emptyObject = sql`'{}'::jsonb`;
const emptyArray = sql`'[]'::jsonb`;

/** Settings as key/value (@veit/app-settings): SMTP, Google OAuth, speech, generated keys (encrypted). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: tz("updated_at").notNull().defaultNow(),
});

/** OpenAI-compatible chat providers of one user, tried by ascending priority when a device has none of its own. */
export const llmProviders = pgTable(
  "llm_providers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    baseUrl: text("base_url").notNull(),
    /** `enc1:` (src/secrets.ts, src/secrets.rs) or ''. */
    apiKey: text("api_key").notNull().default(""),
    model: text("model").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    priority: integer("priority").notNull().default(0),
    /** A first reply without a tool is sent back once: "call a tool if data or an action is needed". */
    nudgeTools: boolean("nudge_tools").notNull().default(false),
    createdAt: tz("created_at").notNull().defaultNow(),
    userId: bigintText("user_id"),
  },
  (t) => [
    foreignKey({ name: "llm_providers_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    index("llm_providers_user").on(t.userId),
  ],
);

/**
 * One ESP each ("chatbot"), with its own voice, personality and memory. Its keys are @veit/api-keys keys with the
 * permission 'device.talk' and the device id as the only resource.
 */
export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    voice: text("voice").notNull().default("vits-piper-de_DE-thorsten-medium"),
    speed: real("speed").notNull().default(sql`1.0`),
    persona: text("persona").notNull().default(""),
    providerId: uuid("provider_id"),
    maxIterations: integer("max_iterations").notNull().default(6),
    busyPhrase: text("busy_phrase").notNull().default("Einen Moment."),
    stillBusyPhrase: text("still_busy_phrase").notNull().default("Ich bin noch dran."),
    toolsEnabled: boolean("tools_enabled").notNull().default(true),
    /** The only memory: what the model itself wrote down for later conversations (500 characters). */
    context: text("context").notNull().default("Neuer Chat, noch kein Gespräch. Nutzer: unbekannt. Thema: keins."),
    /** Owner. Null for the device seeded before any account existed. */
    userId: bigintText("user_id"),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "devices_provider_id_fkey", columns: [t.providerId], foreignColumns: [llmProviders.id] }).onDelete(
      "set null",
    ),
    foreignKey({ name: "devices_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    index("devices_user").on(t.userId),
  ],
);

export const deviceMessages = pgTable(
  "device_messages",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    deviceId: uuid("device_id").notNull(),
    role: text("role").notNull(),
    content: text("content").notNull(),
    metadata: jsonb("metadata").notNull().default(emptyObject),
    createdAt: tz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "device_messages_device_id_fkey", columns: [t.deviceId], foreignColumns: [devices.id] }).onDelete(
      "cascade",
    ),
    index("device_messages_device").on(t.deviceId, t.id),
  ],
);

/** MCP servers of one user. stdio stays stored but the voice server refuses to spawn it. */
export const mcpServers = pgTable(
  "mcp_servers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: bigintText("user_id").notNull(),
    name: text("name").notNull(),
    preset: text("preset").notNull().default(""),
    transport: text("transport").notNull().default("http"),
    url: text("url").notNull().default(""),
    command: text("command").notNull().default(""),
    args: jsonb("args").notNull().default(emptyArray),
    enabled: boolean("enabled").notNull().default(true),
    authType: text("auth_type").notNull().default("none"),
    secretEnc: text("secret_enc").notNull().default(""),
    oauthEnc: text("oauth_enc").notNull().default(""),
    status: text("status").notNull().default("unknown"),
    /** A code from src/failure.rs, worded by the admin area; the technical text is in last_error_detail. */
    lastError: text("last_error").notNull().default(""),
    lastOkAt: tz("last_ok_at"),
    createdAt: tz("created_at").notNull().defaultNow(),
    lastErrorDetail: text("last_error_detail").notNull().default(""),
  },
  (t) => [
    foreignKey({ name: "mcp_servers_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    index("mcp_servers_user").on(t.userId),
  ],
);

export const mcpTools = pgTable(
  "mcp_tools",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    serverId: uuid("server_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    inputSchema: jsonb("input_schema").notNull().default(emptyObject),
    annotations: jsonb("annotations").notNull().default(emptyObject),
    enabled: boolean("enabled").notNull().default(true),
    effect: text("effect"),
    present: boolean("present").notNull().default(true),
  },
  (t) => [
    foreignKey({ name: "mcp_tools_server_id_fkey", columns: [t.serverId], foreignColumns: [mcpServers.id] }).onDelete(
      "cascade",
    ),
    unique("mcp_tools_server_id_name_key").on(t.serverId, t.name),
  ],
);

export const nativeToolPolicies = pgTable(
  "native_tool_policies",
  {
    userId: bigintText("user_id").notNull(),
    name: text("name").notNull(),
    effect: text("effect").notNull(),
    enabled: boolean("enabled").notNull().default(true),
  },
  (t) => [primaryKey({ name: "native_tool_policies_pkey", columns: [t.userId, t.name] })],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: bigintText("user_id").notNull(),
    deviceId: uuid("device_id").notNull(),
    channel: text("channel").notNull(),
    status: text("status").notNull(),
    userText: text("user_text").notNull(),
    finalText: text("final_text").notNull().default(""),
    iterations: integer("iterations").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    error: text("error").notNull().default(""),
    pendingTools: jsonb("pending_tools"),
    startedAt: tz("started_at").notNull().defaultNow(),
    finishedAt: tz("finished_at"),
  },
  (t) => [
    foreignKey({ name: "agent_runs_device_id_fkey", columns: [t.deviceId], foreignColumns: [devices.id] }).onDelete("cascade"),
    foreignKey({ name: "agent_runs_user_fk", columns: [t.userId], foreignColumns: [users.id] }).onDelete("cascade"),
    index("agent_runs_device").on(t.deviceId, t.startedAt.desc().nullsFirst()),
  ],
);

export const agentRunSteps = pgTable(
  "agent_run_steps",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    runId: uuid("run_id").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind").notNull(),
    name: text("name").notNull().default(""),
    payload: jsonb("payload").notNull().default(emptyObject),
    durationMs: integer("duration_ms").notNull().default(0),
    error: text("error").notNull().default(""),
  },
  (t) => [
    foreignKey({ name: "agent_run_steps_run_id_fkey", columns: [t.runId], foreignColumns: [agentRuns.id] }).onDelete(
      "cascade",
    ),
  ],
);

/** Browser OAuth of the Google MCP servers (oauth.ts), 10 minutes each. */
export const oauthStates = pgTable("oauth_states", {
  state: text("state").primaryKey(),
  userId: bigintText("user_id").notNull(),
  serverId: uuid("server_id").notNull(),
  expiresAt: tz("expires_at").notNull(),
});
