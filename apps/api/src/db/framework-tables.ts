import { boolean, pgTable } from "drizzle-orm/pg-core";
import { bigintText } from "./columns.js";

/**
 * Tables of the framework packages, as far as sprachassistent refers to them. The packages create and change them
 * themselves (AUTH_SCHEMA_SQL, API_KEYS_SCHEMA_SQL, idempotent, see migrations.ts). This file is deliberately not
 * in drizzle.config.ts, so drizzle-kit writes no migrations for it.
 */
export const users = pgTable("users", {
  id: bigintText("id").primaryKey(),
  isAdmin: boolean("is_admin").notNull(),
});
