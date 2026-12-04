#!/bin/bash
# Echter Durchlauf von veit-framework/scripts/deploy/release.sh mit deploy/release.conf auf dem CI-Runner (Job
# "release" in .github/workflows/ci.yml): Archiv wie deploy.yml/reusable-deploy.yml, Instanz-Datei aus
# deploy/instances/sprachassistent.env.example (Instanz sprachassistent-ci, Ports 3120/3122), STATE_DIR und WEB_ROOT im
# Temp-Ordner, echtes pm2, PostgreSQL und pg_dump. Der Sprachserver ist hier für x86_64 ohne Feature speech gebaut
# (bin/sprachassistent), die sherpa-onnx-Bibliotheken sind Platzhalter. Die Einrichtung des Hosts (Modelle, SearXNG,
# Chromium) ist abgeschaltet (SPRACHASSISTENT_HOST_SETUP=0).
#
# Geprüft: Trockenlauf; Altbestand gleichen Namens (wie sprachassistent-voice/-web aus /root/sprachassistent) wird
# ersetzt, ein Prozess einer längeren Instanz (sprachassistent-ci-dev-web) bleibt; erstes Release mit Sicherung und
# Migration; beide Prozesse aus dem Release, online, an 127.0.0.1; Schlüssel aus keys/master.key (Web-API und
# Sprachserver lesen denselben Wert); keine Geheimnisse in der pm2-Env; models/ als Link nach STATE_DIR; WEB_ROOT;
# INSTALL_FILTER; zweites Release; Rollback.
#
#   DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/sa_release_ci bash scripts/ci/test-release.sh
# Voraussetzung: pnpm build:deps && pnpm build, bin/sprachassistent (cargo build --release --no-default-features),
# pm2 und pg_dump im PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
REL="$ROOT/veit-framework/scripts/deploy/release.sh"
WORK="$(mktemp -d)"
STATE="$WORK/state"
INST="$WORK/instance.env"
VOICE=3120
WEB=3122
: "${DATABASE_URL:?DATABASE_URL setzen}"
export SPRACHASSISTENT_HOST_SETUP=0

fail() { echo "FEHLER: $*" >&2; pm2 logs --lines 80 --nostream >&2 || true; exit 1; }
cleanup() { pm2 delete sprachassistent-ci-voice sprachassistent-ci-web sprachassistent-ci-dev-web >/dev/null 2>&1 || true; }
trap cleanup EXIT

[ -x "$ROOT/bin/sprachassistent" ] || fail "bin/sprachassistent fehlt (cargo build --release --no-default-features)"
mkdir -p "$ROOT/bin/lib"
for lib in libsherpa-onnx-c-api.so libonnxruntime.so; do [ -e "$ROOT/bin/lib/$lib" ] || : >"$ROOT/bin/lib/$lib"; done

echo "== Instanz-Datei und STATE_DIR"
sed -e "s#^INSTANCE=.*#INSTANCE=sprachassistent-ci#" \
    -e "s#^DOMAIN=.*#DOMAIN=sprachassistent-ci.invalid#" \
    -e "s#^PORT_VOICE=.*#PORT_VOICE=$VOICE#" \
    -e "s#^PORT_API=.*#PORT_API=$WEB#" \
    -e "s#^DATABASE_URL=.*#DATABASE_URL=$DATABASE_URL#" \
    -e "s#^STATE_DIR=.*#STATE_DIR=$STATE#" \
    -e "s#^WEB_ROOT=.*#WEB_ROOT=$WORK/www/sprachassistent-ci#" \
    -e "s#^MIN_FREE_MB=.*#MIN_FREE_MB=1000#" \
    "$ROOT/deploy/instances/sprachassistent.env.example" >"$INST"
echo "BACKUP_DIR=$WORK/backups" >>"$INST"
chmod 600 "$INST"
# Eine längere Instanz mit demselben Anfang (wie plenivo-dev neben plenivo): ihre Prozesse sind kein Altbestand.
export VEIT_ETC="$WORK/etc"
install -d -m 700 "$VEIT_ETC/sprachassistent-ci-dev"
printf 'INSTANCE=sprachassistent-ci-dev
APP=sprachassistent
STATE_DIR=%s/state-dev
' "$WORK" >"$VEIT_ETC/sprachassistent-ci-dev/instance.env"
install -d -m 755 "$STATE"
install -d -m 700 "$STATE/keys"
KEY="ci-hauptschluessel-$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf '%s\n' "$KEY" >"$STATE/keys/master.key"
chmod 600 "$STATE/keys/master.key"
SSO_SECRET="ci-sso-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
printf 'SEARXNG_SECRET=ci-searxng-geheim\nSSO_CLIENT_ID=sprachassistent-ci\nSSO_CLIENT_SECRET=%s\n' "$SSO_SECRET" >"$STATE/env"
chmod 600 "$STATE/env"

echo "== Archiv (wie reusable-deploy.yml mit den Ausschlüssen aus deploy.yml)"
COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
echo "$COMMIT" >"$ROOT/.deploy-commit"
{
  printf '%s\n' node_modules .git .github '.env' '.env.*' '*.keystore' '*.jks' '*.pem' release.tar.gz
  sed -n '/archive-exclude: |/,/^    secrets:/p' "$ROOT/.github/workflows/deploy.yml" | sed -n 's/^        \(\.\/.*\)$/\1/p'
} >"$WORK/exclude.txt"
grep -qx './target' "$WORK/exclude.txt" || fail "Ausschlüsse aus deploy.yml nicht gelesen"
tar -czf "$WORK/release.tar.gz" -C "$ROOT" --exclude-from="$WORK/exclude.txt" .
rm -f "$ROOT/.deploy-commit"
ls -lh "$WORK/release.tar.gz"
tar -tzf "$WORK/release.tar.gz" >"$WORK/archive.txt"
grep -q '^\./bin/sprachassistent$' "$WORK/archive.txt" || fail "Sprachserver fehlt im Archiv"
grep -qE '^\./(target|firmware|apps/web/src)/' "$WORK/archive.txt" && fail "ausgeschlossene Ordner im Archiv"

echo "== Altbestand: gleichnamige pm2-Prozesse aus einem anderen Ordner (wie aus /root/sprachassistent)"
mkdir -p "$WORK/alt"
printf 'setInterval(() => {}, 1000);\n' >"$WORK/alt/index.js"
for name in sprachassistent-ci-voice sprachassistent-ci-web sprachassistent-ci-dev-web; do
  (cd "$WORK/alt" && pm2 start index.js --name "$name" >/dev/null)
done

echo "== Trockenlauf"
bash "$REL" --instance-file "$INST" --archive "$WORK/release.tar.gz" --commit "$COMMIT" --dry-run
[ ! -e "$STATE/releases/$COMMIT" ] || fail "Trockenlauf hat etwas angelegt"

echo "== erstes Release"
bash "$REL" --instance-file "$INST" --archive "$WORK/release.tar.gz" --commit "$COMMIT" 2>&1 | tee "$WORK/release1.log"
[ "$(readlink "$STATE/current")" = "releases/$COMMIT" ] || fail "current zeigt nicht auf $COMMIT"
grep -q 'Altbestand' "$WORK/release1.log" || fail "Altbestand nicht gemeldet"
grep -q 'Einrichtung des Hosts übersprungen' "$WORK/release1.log" || fail "hook_after_install lief nicht"
pm2 jlist | node -e '
  let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
    const all = JSON.parse(s);
    for (const name of ["sprachassistent-ci-voice", "sprachassistent-ci-web"]) {
      const p = all.find((x) => x.name === name);
      if (!p || p.pm2_env.status !== "online") { console.error(name, "nicht online"); process.exit(1); }
      if (!String(p.pm2_env.pm_cwd).startsWith(process.argv[1])) { console.error(name, "nicht aus dem Release"); process.exit(2); }
      const env = JSON.stringify(p.pm2_env);
      if (env.includes("postgres:postgres") || env.includes(process.argv[2]) || env.includes(process.argv[3]) || env.includes("ci-searxng-geheim")) {
        console.error(name, "Geheimnis in der pm2-Env"); process.exit(3);
      }
    }
    const dev = all.find((x) => x.name === "sprachassistent-ci-dev-web");
    if (!dev || dev.pm2_env.status !== "online") { console.error("längere Instanz gelöscht"); process.exit(4); }
  });' "$STATE/" "$KEY" "$SSO_SECRET" || fail "pm2-Prozesse (Exit $?)"
[ "$(readlink "$WORK/www/sprachassistent-ci")" = "$STATE/current/apps/web/dist" ] || fail "WEB_ROOT ist kein Symlink auf current"
[ -f "$WORK/www/sprachassistent-ci/index.html" ] || fail "Adminbereich fehlt unter WEB_ROOT"
[ "$(readlink "$STATE/current/models")" = "$STATE/models" ] || fail "models/ ist kein Link nach STATE_DIR"
ls -d "$WORK"/backups/*/ >/dev/null 2>&1 || fail "keine Sicherung vor der Migration"
curl -fsS "http://127.0.0.1:$WEB/v1/ready" | grep -q '"ok":true' || fail "Web-API /v1/ready"
curl -fsS "http://127.0.0.1:$WEB/v1/health/ready" | grep -q '"db":{"ok":true}' || fail "Web-API /v1/health/ready ohne Datenbank"
curl -fsS "http://127.0.0.1:$VOICE/v1/health" | grep -q '"db":true' || fail "Sprachserver /v1/health ohne Datenbank"
# Anmeldung nur über das zentrale Konto: lokal 403, /v1/auth/login leitet zum IdP (503, solange er nicht erreichbar ist).
CODE="$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
  -d '{"email":"ci@sa-ci.invalid","password":"egal-egal-egal"}' "http://127.0.0.1:$WEB/v1/auth/login")"
[ "$CODE" = 403 ] || fail "lokale Anmeldung ist nicht gesperrt ($CODE)"
LOGIN="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WEB/v1/auth/login?next=/")"
case "$LOGIN" in 302|503) ;; *) fail "SSO-Login fehlt ($LOGIN)" ;; esac
# Die Web-API spricht den Sprachserver auf PORT_VOICE an (Instanz-Datei), nicht auf 3020.
ss -ltnH | awk '{print $4}' | grep -E ":($VOICE|$WEB)\$" | grep -vE '^(127\.0\.0\.1|\[::1\]):' && fail "lauscht nicht nur auf 127.0.0.1"
psql -X -At "$DATABASE_URL" -c "SELECT count(*) FROM drizzle.__drizzle_migrations" | grep -qx 1 || fail "Baseline nicht verbucht"

echo "== Hauptschlüssel aus keys/master.key: Web-API verschlüsselt damit, der Sprachserver liest denselben Wert"
cd "$STATE/current/apps/api"
STATE_DIR="$STATE" node --env-file="$INST" --input-type=module -e '
  const { appSettings } = await import("./dist/settings.js");
  const pepper = await appSettings.get("api_key_pepper");
  if (!pepper) { console.error("api_key_pepper fehlt"); process.exit(1); }
  const { pool } = await import("./dist/db/client.js");
  const raw = await pool.query("SELECT value FROM app_settings WHERE key = $1", ["api_key_pepper"]);
  if (!raw.rows[0].value.startsWith("enc1:")) { console.error("nicht verschlüsselt"); process.exit(1); }
  await pool.end();' || fail "Schlüssel aus der Datei (Web-API)"
cd "$ROOT"
# Der Sprachserver bricht ohne lesbaren Schlüssel ab (src/secrets.rs): mit zu offener Datei startet er nicht, mit der
# richtigen schon (direkt aus dem Release, auf einem eigenen Port, wie pm2 ihn startet).
voice_once() {
  (cd "$STATE/current" && env -i PATH="$PATH" STATE_DIR="$STATE" VEIT_INSTANCE_FILE="$INST" HOST=127.0.0.1 PORT=3129     timeout 8 bin/sprachassistent) >"$WORK/voice.log" 2>&1
}
chmod 644 "$STATE/keys/master.key"
if voice_once; then fail "Sprachserver startet trotz offener Schlüsseldatei"; fi
grep -q 'master-key' "$WORK/voice.log" || { cat "$WORK/voice.log"; fail "keine Meldung zur Schlüsseldatei"; }
chmod 600 "$STATE/keys/master.key"
voice_once || [ $? = 124 ] || { cat "$WORK/voice.log"; fail "Sprachserver startet mit der Schlüsseldatei nicht"; }
grep -q 'hoert auf http://127.0.0.1:3129' "$WORK/voice.log" || { cat "$WORK/voice.log"; fail "Sprachserver lauscht nicht"; }

echo "== INSTALL_FILTER (@sprachassistent/api...): nur Laufzeit-Pakete"
R="$STATE/current"
[ -d "$R/apps/api/node_modules/fastify" ] || fail "API-Abhängigkeiten fehlen"
[ -e "$R/veit-framework/packages/db/node_modules/pg" ] || fail "pg für veit-db-migrate fehlt"
[ ! -e "$R/apps/web/node_modules" ] || fail "Web-Pakete installiert (Filter greift nicht)"
[ ! -e "$R/apps/api/node_modules/typescript" ] || fail "devDependencies installiert (--prod greift nicht)"
[ ! -e "$R/apps/api/node_modules/drizzle-kit" ] || fail "drizzle-kit im Release"
(cd "$R" && STATE_DIR="$STATE" bash -c "set -a; . '$INST'; set +a; $(bash -c 'PORT_API=1; PORT_VOICE=2; source deploy/release.conf; printf %s "$MIGRATE_CMD"')") \
  | tail -n 1 | grep -q 'SQL 0, Code 0' || fail "veit-db-migrate im Release"

echo "== zweites Release, dann Rollback"
bash "$REL" --instance-file "$INST" --archive "$WORK/release.tar.gz" --commit "second-$COMMIT" 2>&1 | tee "$WORK/release2.log"
[ "$(readlink "$STATE/current")" = "releases/second-$COMMIT" ] || fail "zweites Release nicht aktiv"
grep -q 'Altbestand' "$WORK/release2.log" && fail "Prozess aus STATE_DIR als Altbestand gelöscht"
bash "$REL" --instance-file "$INST" --rollback
[ "$(readlink "$STATE/current")" = "releases/$COMMIT" ] || fail "Rollback nicht auf $COMMIT"
curl -fsS "http://127.0.0.1:$WEB/v1/health/ready" >/dev/null || fail "Web-API nach Rollback"
curl -fsS "http://127.0.0.1:$VOICE/v1/health" >/dev/null || fail "Sprachserver nach Rollback"
bash "$REL" --instance-file "$INST" --status

echo "Release-Test: alles ok"
