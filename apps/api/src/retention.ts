import { startVeitRetention, type VeitRetentionRule } from "@veit/db/retention";
import { pool } from "./db/client.js";

/**
 * Löschfristen (einheitlich, veit-framework docs/datenschutz-fristen.md). Gesprächsverlauf und Abläufe 30 Tage
 * (`agent_run_steps` geht per Fremdschlüssel mit), offene Google-Anmeldungen 1 Tag nach Ablauf. Der Sprachserver (Rust)
 * schreibt in dieselbe Datenbank; gelöscht wird nur hier.
 */
export const RETENTION_RULES: VeitRetentionRule[] = [
  { table: "agent_runs", column: "started_at" },
  { table: "device_messages", column: "created_at" },
  { table: "oauth_states", column: "expires_at", days: 1 },
];

export function startRetention(): () => void {
  return startVeitRetention({ pool, rules: RETENTION_RULES });
}
