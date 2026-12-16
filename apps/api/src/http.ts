import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "./env.js";

/** Shared HTTP helpers of the app, the admin and the MCP routes. */

/**
 * Answered as `{ code, detail?, fields? }`. The code is a key the web words (apps/web/src/errors.ts);
 * detail is technical, fields name the inputs that failed validation. The routes of the framework packages (accounts,
 * keys, settings) answer in their own format `{ error, code, … }`, as before.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail = "",
    readonly fields: string[] = [],
  ) {
    super(detail || code);
  }
}

export function errorBody(error: HttpError) {
  return {
    code: error.code,
    ...(error.detail ? { detail: error.detail } : {}),
    ...(error.fields.length ? { fields: error.fields } : {}),
  };
}

/**
 * What an unexpected error may put in the process log: type, code, message and stack. PostgreSQL adds `detail`
 * ("Key (x)=(value) already exists"), `where` and the like, which can quote stored content; they stay out. With
 * LOG_CONTENT=1 (debugging only, never in production, README "Datenschutz") the whole error is logged.
 */
export function safeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    ...(typeof code === "string" ? { code } : {}),
    message: error.message,
    stack: error.stack,
  };
}

export function logError(error: unknown, context: string): void {
  if (process.env.LOG_CONTENT === "1") console.error(context, error);
  else console.error(context, JSON.stringify(safeError(error)));
}

const INVALID_JSON = new Set(["FST_ERR_CTP_INVALID_JSON_BODY", "SPA_INVALID_JSON"]);

/**
 * Error and 404 handlers of the app. HttpError → its status; broken JSON → 400 validation; too large → 413;
 * anything without a code is only "internal" outside the log.
 */
export function registerErrorHandlers(app: FastifyInstance, notFound: (req: FastifyRequest, reply: FastifyReply) => unknown): void {
  app.setErrorHandler((error: FastifyError | HttpError | Error, req: FastifyRequest, reply: FastifyReply) => {
    if (error instanceof HttpError) return reply.status(error.status).send(errorBody(error));
    const fastifyError = error as FastifyError;
    if (fastifyError.code && INVALID_JSON.has(fastifyError.code)) {
      return reply.status(400).send({ code: "validation", detail: "invalid JSON" });
    }
    if (fastifyError.code === "FST_ERR_CTP_BODY_TOO_LARGE") {
      return reply.status(413).send({ code: "too_large", detail: "request body too large" });
    }
    logError(error, "request failed");
    return reply.status(500).send({ code: "internal" });
  });
  app.setNotFoundHandler(notFound);
}

/** Recordings for the speech test in the admin area (POST /v1/admin/transcribe). */
export const AUDIO_TYPES = ["audio/wav", "audio/wave", "application/octet-stream"];

/**
 * Bodies as before with express.json() and express.raw(): JSON is read, an empty body is `{}`; WAV recordings stay a
 * Buffer; any other content type is `{}` (the route's validation then names the missing fields).
 */
export function registerBodyParsers(app: FastifyInstance): void {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    const text = String(body);
    if (text.trim() === "") {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(text));
    } catch {
      const error = new Error("invalid JSON") as FastifyError;
      error.code = "SPA_INVALID_JSON";
      error.statusCode = 400;
      done(error, undefined);
    }
  });
  app.addContentTypeParser(AUDIO_TYPES, { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  app.removeContentTypeParser("text/plain");
  app.addContentTypeParser("*", (_req, payload, done) => {
    payload.resume();
    payload.on("end", () => done(null, {}));
    payload.on("error", (error) => done(error, undefined));
  });
}

export function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issues = result.error.issues;
    throw new HttpError(
      400,
      "validation",
      issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      [...new Set(issues.map((i) => String(i.path[0] ?? "")).filter(Boolean))],
    );
  }
  return result.data;
}

/** A field of a JSON body, or undefined (like `req.body?.text` before). */
export function field(req: FastifyRequest, name: string): unknown {
  const body = req.body;
  return body && typeof body === "object" && !Buffer.isBuffer(body) ? (body as Record<string, unknown>)[name] : undefined;
}

/** Forwards to the voice server's internal routes and passes its answer through (JSON or audio). */
export async function toVoice(reply: FastifyReply, path: string, init?: { method?: string; body?: unknown }) {
  let upstream: globalThis.Response;
  try {
    upstream = await fetch(`${env.voiceUrl}${path}`, {
      method: init?.method ?? "GET",
      headers: init?.body === undefined ? undefined : { "content-type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new HttpError(502, "voice.unreachable");
  }
  reply.status(upstream.status);
  for (const header of ["content-type", "x-sample-rate", "x-transcript"]) {
    const value = upstream.headers.get(header);
    if (value) reply.header(header, value);
  }
  if (upstream.body) return reply.send(Readable.fromWeb(upstream.body as WebReadableStream));
  return reply.send();
}

/** Forwards a raw body, such as a WAV recording, and returns the JSON answer. */
export async function toVoiceBuffer(reply: FastifyReply, path: string, body: Buffer, contentType: string) {
  let upstream: globalThis.Response;
  try {
    upstream = await fetch(`${env.voiceUrl}${path}`, {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(body),
    });
  } catch {
    throw new HttpError(502, "voice.unreachable");
  }
  const text = await upstream.text();
  return reply
    .status(upstream.status)
    .type(upstream.headers.get("content-type") ?? "application/json")
    .send(text);
}
