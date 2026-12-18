# Installation

This guide installs Unraid Command Center with Docker Compose, which is the recommended way. An alternative using Unraid templates is described in [unraid-setup.md](unraid-setup.md#template-installation).

## Requirements

| | |
|---|---|
| Unraid | 7.x (developed and tested on 7.3). 6.12 should work but is untested. |
| CPU | x86-64 (the image is built for `linux/amd64`) |
| Docker | enabled (*Settings › Docker*) |
| Compose | `docker compose` (installed by the *Docker Compose Manager* plugin, or available in the Unraid 7 shell) |
| Memory | about 150–250 MB in normal operation (limits: 768 MB dashboard, 192 MB agent, 64 MB proxy) |
| Disk | a few hundred MB in appdata (database grows with history and logs; Geo-IP database ≈ 125 MB) |

## 1. Create the project directory

Open a terminal on your Unraid server (WebGUI › terminal icon, or SSH):

```bash
mkdir -p /mnt/user/appdata/unraid-command-center
cd /mnt/user/appdata/unraid-command-center
wget https://raw.githubusercontent.com/lunixxx37/unraid-command-center/main/docker-compose.yml
wget -O .env https://raw.githubusercontent.com/lunixxx37/unraid-command-center/main/.env.example
mkdir -p empty
```

The `empty` directory is mounted in place of optional data sources you have not configured.

## 2. Configure (optional)

Edit `.env` (`nano .env`). Everything works with the defaults, but you probably want to set:

```ini
TZ=Europe/Berlin                 # your time zone (also places the server on the Geo Map)
CC_SYSLOG_DIR=/mnt/user/system   # if Unraid's local syslog server writes a persistent log there
```

Optional integrations:

| Feature | Variables |
|---|---|
| Geo Map of real web accesses, proxy monitoring | `CC_NPM_LOG_DIR`, `CC_NPM_PROXY_DIR` (Nginx Proxy Manager) |
| DNS statistics | `CC_ADGUARD_DIR_1`, `CC_DNS_INSTANCES` (AdGuard Home) |
| Intel iGPU engine statistics, CPU pinning | `docker-compose.override.yml`, see [unraid-setup.md](unraid-setup.md) |

All variables are explained in [configuration.md](configuration.md).

## 3. Start

```bash
docker compose up -d
docker compose ps
```

Four containers are created: `cc-init` runs once (it creates the data directory with the right owner and exits), then `cc-app`, `cc-agent` and `cc-socket-proxy` keep running.

> [!NOTE]
> The containers use the restart policy `unless-stopped`, so Docker starts them again after a reboot. You do not need to add them to Unraid's autostart list.

## 4. First-run setup

1. Open `http://<your-server-ip>:8765` in a browser on your LAN.
2. Show the one-time setup token:
   ```bash
   docker logs cc-app 2>&1 | grep -i "setup token"
   ```
3. Enter the token, then choose a username and a password (at least 12 characters).

The token only works while no account exists. It prevents someone else on your network from completing the setup before you. If you lose it, `docker restart cc-app` prints a new one (as long as no account exists).

## 5. First steps

- **Settings › Appearance:** language (English/German), theme, density, motion.
- **Settings › Data sources:** shows which sources are active and why a source is unavailable.
- **Alerts › Channels:** ntfy is used automatically if Unraid's ntfy notification agent is configured. Discord, Telegram and e-mail can be added.
- **Overview › Edit layout** (or press `E`): arrange widgets per screen size.

## Updating

```bash
cd /mnt/user/appdata/unraid-command-center
docker compose pull
docker compose up -d
```

Your data (`./data`) is kept. Check the [changelog](../CHANGELOG.md) before updating between minor versions.

## Uninstalling

```bash
cd /mnt/user/appdata/unraid-command-center
docker compose down
docker image rm ghcr.io/lunixxx37/unraid-command-center:latest
```

> [!WARNING]
> Deleting `/mnt/user/appdata/unraid-command-center` removes all history, logs, alert rules and settings permanently.

## Building from source

If you prefer to build the image on the server itself:

```bash
git clone https://github.com/lunixxx37/unraid-command-center.git
cd unraid-command-center
CC_CPUSET=0,1 bash scripts/build-on-unraid.sh   # optional: limit the build to specific CPU threads
docker compose up -d
```

See [docker.md](docker.md) for image tags and build details.
