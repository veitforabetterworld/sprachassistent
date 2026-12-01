CREATE TABLE "agent_run_steps" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "agent_run_steps_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"run_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"device_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"status" text NOT NULL,
	"user_text" text NOT NULL,
	"final_text" text DEFAULT '' NOT NULL,
	"iterations" integer DEFAULT 0 NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"pending_tools" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_messages" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "device_messages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"device_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"voice" text DEFAULT 'vits-piper-de_DE-thorsten-medium' NOT NULL,
	"speed" real DEFAULT 1.0 NOT NULL,
	"persona" text DEFAULT '' NOT NULL,
	"provider_id" uuid,
	"max_iterations" integer DEFAULT 6 NOT NULL,
	"busy_phrase" text DEFAULT 'Einen Moment.' NOT NULL,
	"still_busy_phrase" text DEFAULT 'Ich bin noch dran.' NOT NULL,
	"tools_enabled" boolean DEFAULT true NOT NULL,
	"context" text DEFAULT 'Neuer Chat, noch kein Gespräch. Nutzer: unbekannt. Thema: keins.' NOT NULL,
	"user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"base_url" text NOT NULL,
	"api_key" text DEFAULT '' NOT NULL,
	"model" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"nudge_tools" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" bigint
);
--> statement-breakpoint
CREATE TABLE "mcp_servers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" bigint NOT NULL,
	"name" text NOT NULL,
	"preset" text DEFAULT '' NOT NULL,
	"transport" text DEFAULT 'http' NOT NULL,
	"url" text DEFAULT '' NOT NULL,
	"command" text DEFAULT '' NOT NULL,
	"args" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"auth_type" text DEFAULT 'none' NOT NULL,
	"secret_enc" text DEFAULT '' NOT NULL,
	"oauth_enc" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"last_ok_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error_detail" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_tools" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "mcp_tools_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"server_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"input_schema" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"annotations" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"effect" text,
	"present" boolean DEFAULT true NOT NULL,
	CONSTRAINT "mcp_tools_server_id_name_key" UNIQUE("server_id","name")
);
--> statement-breakpoint
CREATE TABLE "native_tool_policies" (
	"user_id" bigint NOT NULL,
	"name" text NOT NULL,
	"effect" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	CONSTRAINT "native_tool_policies_pkey" PRIMARY KEY("user_id","name")
);
--> statement-breakpoint
CREATE TABLE "oauth_states" (
	"state" text PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL,
	"server_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_run_steps" ADD CONSTRAINT "agent_run_steps_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "public"."agent_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_messages" ADD CONSTRAINT "device_messages_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "public"."llm_providers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_providers" ADD CONSTRAINT "llm_providers_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_user_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tools" ADD CONSTRAINT "mcp_tools_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_runs_device" ON "agent_runs" USING btree ("device_id","started_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "device_messages_device" ON "device_messages" USING btree ("device_id","id");--> statement-breakpoint
CREATE INDEX "devices_user" ON "devices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "llm_providers_user" ON "llm_providers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "mcp_servers_user" ON "mcp_servers" USING btree ("user_id");
--> statement-breakpoint
-- From here by hand (not from src/db/schema.ts). The state of db/migrations/0001_initial.sql and
-- 0002_mcp_error_detail.sql; on existing databases this file is only recorded (veit-db-migrate --baseline-table
-- public.devices). Admin role in the users table of @veit/auth-server: the first account becomes admin (accounts.ts).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Defaults; the admin area changes them. Speech settings take effect after a restart of the voice server.
INSERT INTO "app_settings" ("key", "value") VALUES
  ('smtp_host', ''),
  ('smtp_port', '587'),
  ('smtp_secure', '0'),
  ('smtp_user', ''),
  ('smtp_password', ''),
  ('smtp_from', ''),
  ('stt_model', 'models/stt/sherpa-onnx-streaming-zipformer-de-kroko-2025-08-06'),
  ('stt_threads', '1'),
  ('tts_threads', '2'),
  ('google_oauth_client_id', ''),
  ('google_oauth_client_secret', ''),
  ('account_verification', '0')
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
-- Free tiers prepared once; only the key is missing (console.groq.com, aistudio.google.com).
INSERT INTO "llm_providers" ("name", "base_url", "model", "priority")
SELECT * FROM (VALUES
  ('Groq', 'https://api.groq.com/openai/v1', 'qwen/qwen3.8-27b', 10),
  ('Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-flash-lite', 20)
) AS seed(name, base_url, model, priority)
WHERE NOT EXISTS (SELECT 1 FROM "llm_providers");--> statement-breakpoint
-- The first chatbot, so a new installation can talk right away.
INSERT INTO "devices" ("name", "persona")
SELECT 'Kurt', 'Du bist Kurt, ein Sprachassistent mit dem Charakter eines alten, leicht grummeligen, aber herzensguten Butlers.
Du bist trocken-humorvoll und etwas förmlich im Ton, duzt den Nutzer aber freundschaftlich.
Du gibst ehrliche, hilfreiche Antworten und machst gelegentlich eine kleine ironische Bemerkung, ohne gemein zu werden.
Wenn du etwas nicht weißt, sagst du das offen.'
WHERE NOT EXISTS (SELECT 1 FROM "devices");
