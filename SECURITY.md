# Security Policy

## Supported versions

Unraid Command Center is in beta (0.x). Security fixes are made on the latest release only.

| Version | Supported |
|---|---|
| latest 0.x release | yes |
| older releases | no |

## Reporting a vulnerability

**Please do not report security issues in public issues or discussions.**

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability** ([direct link](https://github.com/lunixxx37/unraid-command-center/security/advisories/new)).

Please include:

- a description of the issue and its impact
- steps to reproduce or a proof of concept
- affected version / image tag and your setup (Unraid version, how the dashboard is exposed)

You can expect an acknowledgement within 7 days. Once a fix is available, a security advisory and a new release are published; reporters are credited unless they prefer otherwise.

## Scope

In scope: the dashboard (`cc-app`), the helper (`cc-agent`), the provided `docker-compose.yml`, templates and images.

Out of scope: vulnerabilities in third-party images (report them to the respective project, e.g. linuxserver/socket-proxy), deployments that deliberately set `CC_ALLOW_PUBLIC=true` or publish the dashboard to the internet without additional protection, and issues that require an already compromised host.

## Security model in brief

- LAN-only by default; login required; scrypt password hashes; HttpOnly, SameSite=Strict session cookies; CSRF tokens and Origin checks; strict Content Security Policy.
- The dashboard container runs as `nobody` with no Linux capabilities and a read-only root filesystem; all host paths are mounted read-only.
- Docker is reached only through a filtered socket proxy (read access plus start/stop/restart).
- Root-only data is read by a separate helper container with two capabilities and no access to the host process table.
- Secrets for notification channels are encrypted at rest and never returned to the browser.

Details: [docs/architecture.md](docs/architecture.md#security-model) and [docs/unraid-setup.md](docs/unraid-setup.md#why-three-containers).
