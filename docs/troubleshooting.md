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

## Custom Dashboard

| Symptom | Cause and fix |
|---|---|
| Bar "‘…’ was saved elsewhere" and save state "Changed elsewhere" | The dashboard was saved in another tab or on another device while you were editing. Choose **Keep my draft** (your next save replaces the other version), **Load the saved version** (your draft is discarded; undoable) or **Save mine as a copy**. Save is paused until you choose. |
| Bar "A draft from this browser differs from the stored one" | This browser kept a draft locally (for example offline) while another browser stored a different draft on the server. Choose **Use this draft** or **Use stored draft**. To avoid it, edit one dashboard in one place at a time. |
| Save state "Offline – kept locally" | The server could not be reached. The draft is kept in this browser and retried automatically; click the save state to retry now. Do not clear the browser's site data before it shows "Unsaved changes" or "Saved" again. |
| Save state "Could not save" | The server rejected the request. Click the save state for the reason (for example a limit such as 60 widgets or 192 KiB per dashboard). |
| Presentation started from a URL or bookmark is not fullscreen | Browsers allow fullscreen only after a click or key press. A presentation opened from a URL runs chrome-free inside the window; use **Enter fullscreen** in the control pill, or start the browser in its kiosk or fullscreen mode (for example `chromium --kiosk "<url>"`). |
| "The browser can keep the display awake only over HTTPS" | The Screen Wake Lock API needs a secure origin. Serve the Command Center through an HTTPS reverse proxy on your LAN, or disable sleep on the display or in the operating system. |
| The wall display shows the sign-in page | The session expired. Sign in once with "Keep me signed in"; the presentation URL resumes after sign-in. |
| View mode shows an older layout than the editor | View mode and wall displays show the **saved** version. Press **Save** in the editor; open displays pick up the new version within 30 seconds. |
| Widget stays on a skeleton or shows "checking" | The source list or the first data of the widget has not arrived yet. If it persists, check *Settings › Data sources*. |
| Import shows "Cannot import" | The review lists the reason per item (not a dashboard export, newer format version, file over 1.5 MiB, document over 192 KiB, more than 60 widgets). Warnings and adjustments do not block the import. |
| Background image is rejected | Only JPEG, PNG and WebP files up to 40 MiB are accepted. The editor scales the image to at most 3840 px and compresses it; it must fit 1 MiB after processing. If it does not, use a smaller or simpler image. More than 60 new images or 16 MiB per user within 24 hours are refused for a while. |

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
