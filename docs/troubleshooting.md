# Troubleshooting

Start with **Settings › Data sources**: it lists every source with its state, the reason and a technical detail (path, error code).

## Installation and access

| Symptom | Cause and fix |
|---|---|
| Browser shows "Only reachable from the local network" (403) | The request came from a public address or through a proxy with a public `X-Forwarded-For`. Use the LAN address, or (not recommended) set `CC_ALLOW_PUBLIC=true`. |
| `cc-app` restarts, log says `EACCES … /data` | The data directory is not owned by 99:99. With Compose, `cc-init` fixes this; with templates run `chown -R 99:99 /mnt/user/appdata/unraid-command-center/data`. |
| `docker compose up` fails: `dependency failed to start: container cc-init exited (1)` | Check `docker logs cc-init`; usually the data path does not exist or is on a read-only location. |
| Lost the setup token | `docker restart cc-app` prints a new one as long as no account exists. |
| Forgot the password | Stop the stack, then `sqlite3 data/commandcenter.db "DELETE FROM sessions; DELETE FROM users;"`, start again and repeat the first-run setup. Settings and history are kept. |
| Page stays on an old error after an update | Reload with cache bypass (Ctrl+Shift+R). |

## Data sources

| Symptom | Cause and fix |
|---|---|
| VMs missing or "libvirt not responding" | The VM manager is disabled, or libvirt was restarted after the container started (the socket file changed). `docker restart cc-app`. |
| No container CPU/memory | `/sys/fs/cgroup` is not mounted or the host does not use cgroup v2. |
| GPU engines "unavailable" | `/dev/dri` is not passed to `cc-agent` (see [unraid-setup.md](unraid-setup.md#intel-igpu-engine-statistics)) or the GPU is not an Intel GPU. |
| CPU power "unavailable" | The CPU or kernel does not expose RAPL (`/sys/devices/virtual/powercap/intel-rapl`). Common on some AMD systems. |
| Logs only since the last reboot | The syslog in `/var/log` lives in RAM. Enable Unraid's local syslog server and set `CC_SYSLOG_DIR`. |
| DNS numbers lag behind | AdGuard Home writes its query log in blocks; this is normal. |
| Geo Map almost empty | No Nginx Proxy Manager logs are mounted, or external requests reach the proxy through a tunnel that hides the client IP (shown as "origin hidden"). |
| "No Geo-IP database loaded" | The download from download.db-ip.com failed (no internet access from `cc-net`?) or `CC_GEO_AUTODOWNLOAD=false`. Use *Settings › Geo-IP › Load database*. |
| Service shown as down although it works | Service checks connect from `cc-app` to the published port. Containers on a macvlan/ipvlan network (`br0`) are checked on their own IP; this needs Unraid's *Host access to custom networks*. |
| Too many container log lines | Lower the rate limit or exclude chatty containers in *Settings › Container logs*. |

## Notifications

| Symptom | Cause and fix |
|---|---|
| ntfy test fails | Unraid's ntfy agent is not enabled, or `/boot/config/plugins/dynamix` is not mounted into `cc-agent`. |
| Pushes in the wrong language | Notifications use the language selected in *Settings › Appearance*. Texts created before a switch keep their language. |
| Too many pushes | Raise thresholds or durations in *Alerts › Rules*, or disable "notify" for a rule. Repeated alerts of the same rule and subject are pushed at most once per 30 minutes. |

## Collecting information for a bug report

```bash
docker compose ps
docker logs --tail 200 cc-app
docker logs --tail 100 cc-agent
docker stats --no-stream cc-app cc-agent cc-socket-proxy
```

Please remove IP addresses, domains and other private data before posting logs.
