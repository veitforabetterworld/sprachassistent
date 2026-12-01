#!/usr/bin/env node
/**
 * veit-framework muss auf origin/<branch> zeigen. Der Branch steht in .gitmodules (`branch =`), Standard development.
 *
 * Ausnahme für gekoppelte Feature-Branches (sprachassistent und Framework ändern sich gemeinsam, das Framework ist noch nicht
 * in development): .gitmodules nennt dann `feature/<name>`. Erlaubt sind nur `development` und `feature/*`.
 * `VEIT_FRAMEWORK_PIN_BRANCH` hat Vorrang; die CI setzt ihn bei Pushes auf development und deploy auf `development`,
 * damit ein Feature-Pin dort nie durchgeht (.github/workflows/ci.yml).
 */
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "veit-framework/scripts/check-submodule-pins.mjs");

function gitmodulesBranch() {
  try {
    return execFileSync("git", ["config", "-f", ".gitmodules", "submodule.veit-framework.branch"], { cwd: repoRoot, encoding: "utf8" }).trim();
  } catch {
    return "";
  }
}

const branch = process.env.VEIT_FRAMEWORK_PIN_BRANCH?.trim() || gitmodulesBranch() || "development";
if (branch !== "development" && !/^feature\/[A-Za-z0-9._-]+$/.test(branch)) {
  console.error(`check-submodule-pins: Branch ${branch} nicht erlaubt (nur development oder feature/*)`);
  process.exit(1);
}
if (branch !== "development") {
  console.warn(`check-submodule-pins: Ausnahme aktiv, veit-framework wird gegen origin/${branch} geprüft (vor dem Merge auf development umstellen)`);
}

const result = spawnSync(process.execPath, [script, "--submodule", "veit-framework", "--branch", branch], {
  stdio: "inherit",
  cwd: repoRoot,
});
process.exit(result.status ?? 1);
