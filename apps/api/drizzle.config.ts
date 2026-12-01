import { defineConfig } from "drizzle-kit";

// Only the tables of sprachassistent; those of the framework packages (src/db/framework-tables.ts) are created by
// the packages themselves.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
