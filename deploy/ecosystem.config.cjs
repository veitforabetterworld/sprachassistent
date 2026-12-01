/**
 * pm2-Prozesse einer sprachassistent-Instanz. Namen (<INSTANCE>-voice, <INSTANCE>-web), Ports, Pfade und Env kommen aus
 * der Instanz-Datei /etc/veit/<instanz>/instance.env (veit-framework/scripts/deploy/ecosystem.cjs); release.sh setzt
 * VEIT_INSTANCE_FILE. Geheimnisse stehen nicht in der pm2-Env: Node liest STATE_DIR/env und die Instanz-Datei per
 * --env-file, der Sprachserver dieselben Dateien selbst (src/config.rs); den Hauptschlüssel lesen beide aus
 * STATE_DIR/keys/master.key.
 *
 * Lokal ausprobieren:
 *   VEIT_INSTANCE_FILE=./instance.env VEIT_RELEASE_DIR=$PWD pm2 start deploy/ecosystem.config.cjs
 */
const { instanceEcosystem } = require('../veit-framework/scripts/deploy/ecosystem.cjs');

module.exports = instanceEcosystem({
  apps: [
    // Rust: Spracherkennung, KI, Sprachausgabe; /v1/talk und /v1/health. Arbeitsverzeichnis = Release (models/,
    // apps/api/drizzle für die Startprüfung), Bibliotheken aus bin/lib (rpath).
    {
      role: 'voice',
      script: 'bin/sprachassistent',
      interpreter: 'none',
      port: 'PORT_VOICE',
      max_memory_restart: '1500M',
      time: true,
    },
    // Node: Konten, ESP-Schlüssel, Adminbereich; der Rest von /v1. Spricht den Sprachserver auf PORT_VOICE an.
    { role: 'web', cwd: 'apps/api', script: 'dist/index.js', port: 'PORT_API', max_memory_restart: '400M', time: true },
  ],
});
