#!/bin/bash
# Migrationen über veit-db-migrate (Job "migrate" in .github/workflows/ci.yml), mit dem MIGRATE_CMD aus
# deploy/release.conf und den gebauten Dateien (dist):
#   1. "alt": Datenbank im Stand der Produktion vor der Umstellung (Framework-Schema, db/migrations/0001 und 0002 aus
#      dem Commit ALT, schema_migrations samt data_0001_secret_box, Beispieldaten). Der Runner verbucht 0000_baseline
#      nur; zweiter Lauf: nichts.
#   2. "neu": leere Datenbank, der Runner legt alles an.
#   3. Beide Schemas (Spalten, Schlüssel, Prüfungen, Indizes) sind gleich, die Daten in "alt" sind unverändert.
#   4. Der Sprachserver sieht auf beiden nichts Offenes (gleiche Logik wie src/store.rs, per SQL nachgebildet).
#
#   PGURL=postgresql://postgres:postgres@127.0.0.1:5432 bash scripts/ci/test-migrations.sh <ALT>
# Voraussetzung: pnpm build:deps, pnpm --filter @sprachassistent/api build, psql, git mit Verlauf (fetch-depth 0).
set -euo pipefail

ALT="${1:?Commit mit db/migrations angeben}"
: "${PGURL:?PGURL setzen (ohne Datenbanknamen)}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"
fail() { echo "FEHLER: $*" >&2; exit 1; }
PSQL=(psql -X -v ON_ERROR_STOP=1 -q)

MIGRATE_CMD="$(bash -c 'PORT_API=1; PORT_VOICE=2; source deploy/release.conf; printf %s "$MIGRATE_CMD"')"
echo "MIGRATE_CMD: $MIGRATE_CMD"
migrate() { DATABASE_URL="$PGURL/$1" bash -c "$MIGRATE_CMD"; }

for db in sa_alt sa_neu; do
  "${PSQL[@]}" "$PGURL/postgres" -c "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db"
done

echo "== alt: Stand vor der Umstellung (Framework-Schema + db/migrations aus $ALT)"
FRAMEWORK_SQL="$(cd apps/api && node --input-type=module -e '
  const { AUTH_SCHEMA_SQL } = await import("@veit/auth-server/pg");
  const { API_KEYS_SCHEMA_SQL } = await import("@veit/api-keys/pg");
  process.stdout.write([AUTH_SCHEMA_SQL, API_KEYS_SCHEMA_SQL].join(";\n"));')"
{
  echo "BEGIN;"
  printf '%s;\n' "$FRAMEWORK_SQL"
  echo "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW());"
  for m in 0001_initial 0002_mcp_error_detail; do
    git show "$ALT:db/migrations/$m.sql"
    echo
    echo "INSERT INTO schema_migrations (name) VALUES ('$m.sql');"
  done
  cat <<'SQL'
INSERT INTO schema_migrations (name) VALUES ('data_0001_secret_box');
INSERT INTO users (email, first_name, last_name, password_hash, email_verified_at) VALUES ('alt@sa-ci.invalid', 'A', 'B', 'x', NOW());
UPDATE users SET is_admin = true WHERE email = 'alt@sa-ci.invalid';
UPDATE devices SET user_id = (SELECT id FROM users WHERE email = 'alt@sa-ci.invalid');
UPDATE llm_providers SET user_id = (SELECT id FROM users WHERE email = 'alt@sa-ci.invalid');
INSERT INTO device_messages (device_id, role, content) SELECT id, 'user', 'Hallo Kurt' FROM devices;
UPDATE app_settings SET value = 'mail.example' WHERE key = 'smtp_host';
COMMIT;
SQL
} | "${PSQL[@]}" "$PGURL/sa_alt"

echo "== alt: Trockenlauf, dann Migration (Baseline nur verbuchen)"
DATABASE_URL="$PGURL/sa_alt" bash -c "$MIGRATE_CMD --dry-run" | tee /tmp/dry.log
grep -q 'Baseline marked, SQL 0, Code 0' /tmp/dry.log || fail "Trockenlauf auf alt"
migrate sa_alt | tee /tmp/alt1.log
grep -q 'Baseline marked, SQL 0, Code 0' /tmp/alt1.log || fail "Baseline auf alt nicht nur verbucht"
grep -q 'Vorbereitung auth-server' /tmp/alt1.log || fail "Vorbereitung (Framework-Schema) lief nicht"
migrate sa_alt | tee /tmp/alt2.log
grep -q 'Baseline already, SQL 0, Code 0' /tmp/alt2.log || fail "zweiter Lauf auf alt nicht leer"

echo "== neu: leere Datenbank"
migrate sa_neu | tee /tmp/neu.log
grep -q 'Baseline empty-database, SQL 1, Code 0' /tmp/neu.log || fail "frische Datenbank nicht angelegt"
migrate sa_neu | grep -q 'SQL 0, Code 0' || fail "zweiter Lauf auf neu nicht leer"

echo "== Schemas vergleichen (alle Tabellen in public außer schema_migrations)"
fingerprint() {
  "${PSQL[@]}" -At "$PGURL/$1" <<'SQL'
WITH t AS (
  SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
)
SELECT 'col|' || a.attrelid::regclass || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' ||
       a.attnotnull || '|' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || '|' || a.attidentity::text
FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
WHERE a.attrelid IN (SELECT oid FROM t) AND a.attnum > 0 AND NOT a.attisdropped
UNION ALL
SELECT 'con|' || conrelid::regclass || '|' || conname || '|' || pg_get_constraintdef(oid)
FROM pg_constraint WHERE conrelid IN (SELECT oid FROM t)
UNION ALL
SELECT 'idx|' || indexrelid::regclass || '|' || pg_get_indexdef(indexrelid)
FROM pg_index WHERE indrelid IN (SELECT oid FROM t)
UNION ALL
SELECT 'set|' || key FROM app_settings
ORDER BY 1;
SQL
}
fingerprint sa_alt >/tmp/alt.fp
fingerprint sa_neu >/tmp/neu.fp
wc -l /tmp/alt.fp /tmp/neu.fp
diff -u /tmp/alt.fp /tmp/neu.fp || fail "Schema von bestehender und frischer Datenbank unterscheidet sich"
echo "== Vergleich mit dem Katalog der Produktion (scripts/ci/pi-schema.txt, Stand 30.11.2026, nur eigene Tabellen)"
own() { grep -vE '^set\||\|schema_migrations|^(col|con)\|(users|user_[a-z_]+)\||ON public\.(users|user_[a-z_]+) ' "$1"; }
diff -u <(own scripts/ci/pi-schema.txt) <(own /tmp/alt.fp) || fail "Schema weicht von der Produktion ab"

echo "== Daten in alt unverändert"
[ "$("${PSQL[@]}" -At "$PGURL/sa_alt" -c "SELECT count(*) FROM device_messages WHERE content = 'Hallo Kurt'")" = 1 ] || fail "Nachricht fehlt"
[ "$("${PSQL[@]}" -At "$PGURL/sa_alt" -c "SELECT value FROM app_settings WHERE key = 'smtp_host'")" = mail.example ] || fail "Einstellung verändert"
[ "$("${PSQL[@]}" -At "$PGURL/sa_alt" -c "SELECT is_admin FROM users WHERE email = 'alt@sa-ci.invalid'")" = t ] || fail "Admin verloren"
[ "$("${PSQL[@]}" -At "$PGURL/sa_neu" -c "SELECT count(*) FROM devices WHERE name = 'Kurt'")" = 1 ] || fail "Kurt fehlt in neu"
[ "$("${PSQL[@]}" -At "$PGURL/sa_neu" -c "SELECT count(*) FROM llm_providers")" = 2 ] || fail "Anbieter fehlen in neu"

echo "== Sprachserver: nichts offen (jüngster Eintrag des Journals ist verbucht)"
WHEN="$(node -e 'const j=require("./apps/api/drizzle/meta/_journal.json");console.log(Math.max(...j.entries.map(e=>e.when)))')"
for db in sa_alt sa_neu; do
  [ "$("${PSQL[@]}" -At "$PGURL/$db" -c "SELECT max(created_at) >= $WHEN FROM drizzle.__drizzle_migrations")" = t ] || fail "$db: Journal nicht verbucht"
done

echo "Migrations-Test: alles ok"
