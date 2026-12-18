# FAQ

**Does it replace the Unraid WebGUI?**
No. The WebGUI manages the server; the Command Center observes it. Apart from starting, stopping and restarting containers, it does not change anything on your server.

**Does it work without Unraid?**
Partly. Most collectors read standard Linux interfaces (`/proc`, sysfs, cgroups, Docker, libvirt), but storage, parity, SMART, notifications and schedules come from Unraid's own state files. On other systems those areas show "unavailable". Unraid is the only supported platform.

**Does it send data anywhere?**
No telemetry. External connections are: the monthly DB-IP database download (no IP addresses are sent), ICMP pings to the configured targets (default includes 1.1.1.1), and the notification channels you configure. The map uses built-in country borders; there are no tile servers.

**Can I expose it to the internet?**
It is designed for the LAN and rejects public addresses by default. If you need remote access, use a VPN (WireGuard, Tailscale) instead of publishing the port. `CC_ALLOW_PUBLIC=true` exists but is not recommended.

**Why does it need the host's `/proc`?**
To see network interfaces and connections inside every container's network namespace and the host. Because a root process could read other processes' environment through it, the dashboard runs as `nobody` without capabilities. See [unraid-setup.md](unraid-setup.md#why-three-containers).

**Does it wake up spun-down disks?**
No. SMART data and temperatures come from Unraid's own cache; the Command Center never accesses the disks directly.

**How much load does it add?**
About 1–2 % of one CPU core and 100–200 MB of memory in total, see [docker.md](docker.md#resource-usage). Intervals can be increased in *Settings › Polling*.

**My NVIDIA GPU shows "no host telemetry".**
If the GPU is passed through to a VM, the host cannot see it — that is expected. Host-side NVIDIA/AMD telemetry for GPUs used by containers is on the roadmap.

**Can I monitor several servers?**
Not yet. Each installation monitors the server it runs on.

**How do I change the language?**
*Settings › Appearance › Language*. English and German are included; translations are welcome.

**Is there a demo?**
Not yet; see the screenshots in the README.
