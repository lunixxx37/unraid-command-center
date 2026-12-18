#!/bin/bash
# Build the Unraid Command Center image from source directly on an Unraid server.
#
# Usage (from the repository root on the server):
#   CC_CPUSET=0,1 bash scripts/build-on-unraid.sh
#
# The build runs in a dedicated BuildKit container so it can be limited to specific
# CPU threads (CC_CPUSET) and memory (CC_BUILD_MEMORY). This keeps a build from
# competing with pinned VMs. The builder is removed afterwards; its cache is kept.
set -euo pipefail

IMAGE="${CC_IMAGE:-ghcr.io/lunixxx37/unraid-command-center}:${CC_VERSION:-latest}"
CPUSET="${CC_CPUSET:-}"
MEMORY="${CC_BUILD_MEMORY:-3g}"
BUILDER=ccbuilder
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

opts=(--driver docker-container --driver-opt "memory=${MEMORY}" --driver-opt "memory-swap=${MEMORY}")
if [ -n "$CPUSET" ]; then
  opts+=(--driver-opt "\"cpuset-cpus=${CPUSET}\"")
fi

docker buildx inspect "$BUILDER" >/dev/null 2>&1 || docker buildx create --name "$BUILDER" "${opts[@]}" >/dev/null
echo "Building $IMAGE ${CPUSET:+(CPU threads $CPUSET)} …"
docker buildx build --builder "$BUILDER" --load -t "$IMAGE" "$ROOT"
docker buildx rm --keep-state "$BUILDER" >/dev/null 2>&1 || true
echo "Done. Start or update with: docker compose up -d"
