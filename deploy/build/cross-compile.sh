#!/bin/bash
# Baut bin/sprachassistent und bin/lib/*.so für den Raspberry Pi 5 (aarch64) im Docker-Image deploy/build/Dockerfile.
# Läuft in der CI (Job build-pi in ci.yml, build-command in deploy.yml) und lokal mit Docker. Die Caches
# ~/cargo-registry und ~/sherpa-cache sowie target/ hält die CI zwischen den Läufen (actions/cache).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
docker build -t sprachassistent-build deploy/build
mkdir -p ~/cargo-registry ~/sherpa-cache
docker run --rm -v "$PWD:/src" -v ~/cargo-registry:/usr/local/cargo/registry \
  -v ~/sherpa-cache:/root/.cache sprachassistent-build
sudo chown -R "$(id -u):$(id -g)" target bin ~/cargo-registry ~/sherpa-cache
