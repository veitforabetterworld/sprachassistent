import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, "../../../veit-framework/scripts/no-custom-css.mjs");
// Tailwind scans the framework modules the app renders (src/tailwind.css lists the same).
const sources = [
  "./**/*.{tsx,ts}",
  "../../../veit-framework/packages/react-controls/src",
  "../../../veit-framework/packages/react-dialog/src",
  "../../../veit-framework/packages/react-chat/src",
  "../../../veit-framework/packages/react-dnd/src",
  "../../../veit-framework/packages/react-auth/src",
  "../../../veit-framework/packages/react-account/src",
  "../../../veit-framework/packages/react-api-keys/src",
  "../../../veit-framework/packages/react-app-settings/src",
  "../../../veit-framework/packages/react-admin/src",
  "../../../veit-framework/packages/react-theme/src",
  "../../../veit-framework/packages/react-i18n/src",
].flatMap((glob) => ["--source", glob]);
const controls = join(here, "../../../veit-framework/packages/react-account/src");
const result = spawnSync(
  process.execPath,
  [
    runner,
    join(here, "../src"),
    // Eigenes Theme: nur Variablen (src/brand.css).
    "--allow-css",
    "brand.css",
    "--allow-import",
    '@import "./brand.css";',
    "--controls",
    controls,
    ...sources,
  ],
  { stdio: "inherit" },
);
process.exit(result.status ?? 1);
