import { customType } from "drizzle-orm/pg-core";

/** bigint as text, the way node-postgres returns int8 (ids); in SQL a plain bigint. */
export const bigintText = customType<{ data: string; driverData: string }>({
  dataType: () => "bigint",
});
