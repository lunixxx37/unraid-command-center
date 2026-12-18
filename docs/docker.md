# Docker

## Image

One image serves two containers:

```
ghcr.io/lunixxx37/unraid-command-center
```

| Tag | Meaning |
|---|---|
| `latest` | latest release (not set for tags with a pre-release suffix such as `-rc.1`) |
| `edge` | latest build of the `main` branch |
| `0.1.0`, `0.1`, `0` | a specific release, minor or major line (the major-only tag is published from 1.0.0 on) |
| `sha-<commit>` | a specific commit |

Platform: `linux/amd64`. Base image: `node:24-alpine` with `libvirt-client` (virsh), `igt-gpu-tools` (intel_gpu_top), `iputils-ping`, `tini`, `tzdata` and `hwdata-pci`. Default user: `99:99`; `cc-agent` overrides it with root and drops all but two capabilities.

The Dockerfile is a three-stage build: Vite builds the frontend, esbuild bundles the server and the agent into single files, and the runtime stage copies only the results (no `node_modules`).

## Containers

| Container | Command | User | Capabilities | Ports | Networks |
|---|---|---|---|---|---|
| `cc-init` | creates `/data` with owner 99:99, then exits | root | CHOWN, DAC_OVERRIDE, FOWNER | – | none |
| `cc-app` | `node /app/server.mjs` | 99:99 | none | 8765 | cc-net, cc-docker |
| `cc-agent` | `node /app/agent.mjs` | root | DAC_READ_SEARCH, PERFMON | – | cc-net |
| `cc-socket-proxy` | linuxserver/socket-proxy | – | – | – | cc-docker (internal) |

All long-running containers use `read_only: true`, `no-new-privileges`, memory limits, a PID limit, JSON log rotation (10 MB × 3) and `restart: unless-stopped`. Health checks: `GET /api/health` (app) and `GET /health` (agent).

## Building

```bash
docker build -t ghcr.io/lunixxx37/unraid-command-center:dev .
```

On an Unraid server with pinned VMs, use the helper so the build stays on specific threads:

```bash
CC_CPUSET=0,1 CC_VERSION=dev bash scripts/build-on-unraid.sh
CC_VERSION=dev docker compose up -d
```

## Resource usage

Measured on a 20-thread server with about 30 containers and 7 VMs:

| Container | Memory | CPU |
|---|---|---|
| cc-app | 70–150 MB | about 1–2 % of one core (higher for a minute after start while logs are indexed) |
| cc-agent | 30–60 MB | < 0.5 % |
| cc-socket-proxy | about 20 MB | negligible |

## Upgrading

```bash
docker compose pull && docker compose up -d
```

Database migrations run automatically on start. Downgrades are not supported; back up `data/` before upgrading across minor versions.

## Backups

Everything that matters is in `CC_DATA_DIR` (`commandcenter.db`, `secret.key`, `agent/agent.key`, `geo/`). The Geo-IP database is downloaded again automatically. Keep `secret.key` together with the database, otherwise stored notification secrets cannot be decrypted.
