#!/bin/bash
# Self-hosted SearXNG for web_research as a Docker container on 127.0.0.1:8888 (SEARXNG_URL default).
# Called at every deploy by hook_after_install in deploy/release.conf. Idempotent: installs Docker and
# SEARXNG_SECRET only when missing and recreates the container only when the image, settings.yml or its place
# changed.
#
#   SEARXNG_ENV_FILE   file with SEARXNG_SECRET (host: STATE_DIR/env; default .env in the repo root)
#   SEARXNG_CONFIG_DIR settings.yml is copied there and mounted from there, so the container does not depend on a
#                      release directory that gets cleaned up (host: STATE_DIR/searxng; default: deploy/host/searxng)
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMAGE=searxng/searxng:2026.10.27-b5ed73fcb
NAME=sprachassistent-searxng
PORT=8888
ENV_FILE="${SEARXNG_ENV_FILE:-$REPO/.env}"
SETTINGS="$REPO/deploy/host/searxng/settings.yml"
if [ -n "${SEARXNG_CONFIG_DIR:-}" ]; then
  install -d -m 755 "$SEARXNG_CONFIG_DIR"
  install -m 644 "$SETTINGS" "$SEARXNG_CONFIG_DIR/settings.yml"
  SETTINGS="$SEARXNG_CONFIG_DIR/settings.yml"
fi

log() { echo "[sprachassistent-searxng] $*"; }

if ! command -v docker >/dev/null; then
  log "Docker installieren"
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io
  systemctl enable --now docker
fi

if ! grep -q '^SEARXNG_SECRET=.\+' "$ENV_FILE" 2>/dev/null; then
  umask 077
  echo "SEARXNG_SECRET=$(openssl rand -hex 32)" >>"$ENV_FILE"
  umask 022
  log "SEARXNG_SECRET in $ENV_FILE ergänzt"
fi
SECRET="$(sed -n 's/^SEARXNG_SECRET=//p' "$ENV_FILE" | tail -n1)"

WANT="$IMAGE $(sha256sum "$SETTINGS" | cut -c1-64) $SETTINGS"
HAVE="$(docker inspect -f '{{index .Config.Labels "sprachassistent.state"}}' "$NAME" 2>/dev/null || true)"
RUNNING="$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null || echo false)"
if [ "$WANT" = "$HAVE" ] && [ "$RUNNING" = "true" ]; then
  log "Container läuft unverändert"
else
  log "Container starten ($IMAGE)"
  docker pull -q "$IMAGE" >/dev/null
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" --restart unless-stopped \
    -p "127.0.0.1:${PORT}:8080" \
    -e SEARXNG_SECRET="$SECRET" \
    -v "$SETTINGS:/etc/searxng/settings.yml:ro" \
    --label "sprachassistent.state=$WANT" \
    "$IMAGE" >/dev/null
fi

# The JSON format answers 403 while it is not enabled, so this also checks settings.yml.
for _ in $(seq 1 60); do
  if curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/search?q=wetter&format=json" >/dev/null 2>&1; then
    log "bereit auf http://127.0.0.1:${PORT}"
    exit 0
  fi
  sleep 1
done
echo "ERROR: SearXNG antwortet nicht auf :${PORT}, Logs:" >&2
docker logs --tail 40 "$NAME" >&2 || true
exit 1
