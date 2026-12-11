#!/bin/bash
# Baut bin/sprachassistent und bin/lib/*.so für den Raspberry Pi 5 (aarch64) im Docker-Image deploy/build/Dockerfile.
# Läuft in der CI (Job build-pi in ci.yml, build-command in deploy.yml) und lokal mit Docker. Die Caches
# ~/cargo-registry und ~/sherpa-cache sowie target/ hält die CI zwischen den Läufen (actions/cache).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
docker build -t sprachassistent-build deploy/build
mkdir -p ~/cargo-registry ~/sherpa-cache
MOUNTS=(-v "$PWD:/src" -v ~/cargo-registry:/usr/local/cargo/registry -v ~/sherpa-cache:/root/.cache)
# Der Container schreibt als root. Die Dateien gehen danach (auch bei Fehlern) an den aufrufenden Benutzer zurück,
# sonst scheitert der nächste Checkout der CI. Ohne sudo: chown im selben Image.
give_back() {
  docker run --rm "${MOUNTS[@]}" --entrypoint chown sprachassistent-build -R "$(id -u):$(id -g)" \
    /src/target /src/bin /usr/local/cargo/registry /root/.cache 2>/dev/null || true
}
trap give_back EXIT
docker run --rm "${MOUNTS[@]}" sprachassistent-build
