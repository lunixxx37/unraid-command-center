# Unraid setup

Unraid-specific details: which host paths are used, how to enable optional data sources, CPU pinning, and the template-based installation.

## Host paths and permissions

Every host path is mounted **read-only**.

| Source | Host path | Container | Used for |
|---|---|---|---|
| Host `/proc` | `/proc` | cc-app | network interfaces and connections per network namespace, CPU, memory |
| cgroups | `/sys/fs/cgroup` | cc-app | CPU, memory and I/O per container and VM |
| emhttp | `/var/local/emhttp` | cc-app | array, disks, parity check, SMART, shares (from `var.ini` only harmless keys are read, never the WebGUI CSRF token) |
| Notifications | `/tmp/notifications` | cc-app | Unraid notifications |
| libvirt | `/var/run/libvirt` | cc-app | VM state (only the read-only socket is reachable for uid/gid 99) |
| Syslog | `CC_SYSLOG_DIR` (default `/var/log`) | cc-app | system log |
| Nginx Proxy Manager | `CC_NPM_LOG_DIR`, `CC_NPM_PROXY_DIR` | cc-app | web accesses (Geo Map, Security), proxy targets (Services) |
| RAPL | `/sys/devices/virtual/powercap` | cc-agent | CPU package power |
| dynamix | `/boot/config/plugins/dynamix` | cc-agent | cron schedules and Unraid's ntfy agent |
| AdGuard Home | `CC_ADGUARD_DIR_1/2` | cc-agent | DNS query statistics |
| Docker socket | `/var/run/docker.sock` | cc-socket-proxy | filtered Docker API |

What is **not** mounted: other appdata directories, certificates, your shares, the read-write libvirt socket. The dashboard never writes to the host.

### Why three containers

`cc-app` needs the host's `/proc` to see network connections inside each container. With the host `/proc` mounted, a **root** process could read the environment variables (often passwords and tokens) of every other process, even with all capabilities dropped. `cc-app` therefore runs as `nobody` (99:99) without capabilities, which the kernel denies that access.

A few files are only readable by root: the RAPL energy counter, AdGuard's query log and Unraid's ntfy agent. `cc-agent` reads them. It runs as root but with only `DAC_READ_SEARCH` and `PERFMON`, without the host `/proc` and without a published port. The ntfy topic is read when a notification is sent and never leaves this container.

`cc-socket-proxy` ([linuxserver/socket-proxy](https://github.com/linuxserver/docker-socket-proxy)) is the only container that sees the Docker socket. It allows reading, logs, and start/stop/restart; `exec`, `create`, `delete`, images and volumes are blocked. It sits on an internal network that only `cc-app` can reach.

## Persistent syslog

`/var/log/syslog` lives in RAM and is lost on reboot. Unraid can keep a persistent copy: *Settings › Syslog Server › Local syslog server: Enabled*, choose a share (for example `system`), and set *Remote syslog server* to the server's own IP. Then point the Command Center to that directory:

```ini
CC_SYSLOG_DIR=/mnt/user/system
```

The file name pattern (`syslog` or `syslog-<ip>.log`) is detected automatically.

## Nginx Proxy Manager

```ini
CC_NPM_LOG_DIR=/mnt/user/appdata/NginxProxyManager/log
CC_NPM_PROXY_DIR=/mnt/user/appdata/NginxProxyManager/nginx/proxy_host
```

Adjust the paths to your NPM container's appdata. Only the logs and the proxy-host configuration are mounted, never the certificates.

If a tunnel or NAT sits in front of NPM (for example a VPS that forwards traffic), the proxy logs contain the tunnel's address instead of the real client. List those addresses so they are shown as "origin hidden" instead of being treated as visitors:

```ini
CC_TUNNEL_IPS=10.0.0.1
```

## AdGuard Home

Mount the directory that contains `querylog.json` and name the instance:

```ini
CC_ADGUARD_DIR_1=/mnt/user/appdata/adguard/work/data
CC_DNS_INSTANCES=adguard:/host/adguard1
```

A second instance uses `CC_ADGUARD_DIR_2` and `…,adguard-kids:/host/adguard2`. AdGuard writes its query log in blocks, so new queries appear with a short delay.

## Intel iGPU engine statistics

Frequency and RC6 residency of an Intel iGPU are read from sysfs without any extra permission. Engine utilisation (Render, Video, VideoEnhance …) comes from `intel_gpu_top` in `cc-agent` and needs the DRM device. Create `docker-compose.override.yml` next to `docker-compose.yml`:

```yaml
services:
  cc-agent:
    devices:
      - /dev/dri:/dev/dri
```

Then `docker compose up -d`. With SR-IOV (e.g. the i915-sriov plugin) the physical function is detected automatically.

## CPU pinning

If your VMs have dedicated CPU threads, keep the Command Center off them. Add `cpuset` in `docker-compose.override.yml` (thread numbers as in *Settings › CPU Pinning*):

```yaml
services:
  cc-app:          { cpuset: "0,1" }
  cc-agent:        { cpuset: "0,1" }
  cc-socket-proxy: { cpuset: "0,1" }
```

The dashboard detects thread ownership from the VMs' vCPU pinning and shows it in the CPU heatmap. You can override the detection with `CC_THREAD_OWNERS=0-1:Host;2-11:VM Workstation`.

To limit the build when building from source: `CC_CPUSET=0,1 bash scripts/build-on-unraid.sh`.

## Notifications (ntfy)

If Unraid's ntfy notification agent is enabled (*Settings › Notification Settings › ntfy*), the Command Center uses the same server and topic for its alerts. Nothing has to be configured, and the topic is never shown in the UI or stored by the Command Center.

## Template installation

Prefer Compose. If you want to use Unraid's Docker page instead:

1. Create the network and the data directory:
   ```bash
   docker network create cc-net
   mkdir -p /mnt/user/appdata/unraid-command-center/data/agent
   chown -R 99:99 /mnt/user/appdata/unraid-command-center/data
   ```
2. Copy the three templates from [`unraid/`](../unraid) to `/boot/config/plugins/dockerMan/templates-user/`.
3. In the WebGUI, add the containers in this order: *cc-socket-proxy*, *cc-agent*, *cc-app* (Docker › Add Container › Template).

Limitation: Unraid templates support one network per container, so the socket proxy shares `cc-net` with the other two containers instead of sitting on its own internal network.
