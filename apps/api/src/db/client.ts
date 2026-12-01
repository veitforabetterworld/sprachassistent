import { createDrizzle, createPool } from "@veit/db";
import { env } from "../env.js";
import * as schema from "./schema.js";

/** One pool for everything: the routes, the stores of the framework packages and the health check. */
export const pool = createPool({ connectionString: env.databaseUrl, pool: { application_name: "sprachassistent-web" } });

/** drizzle over the same pool, for new code; the routes so far speak SQL through `pool`, like the voice server. */
export const db = createDrizzle(pool, schema);
