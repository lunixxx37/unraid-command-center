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

**Where are my custom dashboards stored?**
In the Command Center's database (`/data/commandcenter.db`), per user: the saved version, the current draft and the last 10 saved versions. Background images are stored there too, once per image. While you edit, the draft is additionally mirrored in your browser's local storage so nothing is lost if the tab closes. Nothing is stored on the Unraid flash drive. A backup of the data directory includes all dashboards. See [custom-dashboard.md](custom-dashboard.md#saving-drafts-and-versions).

**Can I share a dashboard?**
Use **Export JSON** (card menu, view mode or editor `⋯`) and **Import** on the other installation. The file contains the layout, widget settings, design and an embedded background image, but no measured values, history or credentials. Imported files are treated as data only and are shown in a review before anything is created. Sharing between user accounts of one installation is not built in.

**Why do some widgets show "Not collected" or "Data source not provided"?**
A widget is hatched when its data does not exist on your server: for example no Geo-IP database, no proxy log, or a GPU passed through to a VM. Three widgets — VRAM Usage, GPU Power Consumption and GPU Fan Speed — are "not collected": the Command Center has no collector for these values on any server yet. They are in the catalogue so a dashboard can include them once collectors exist; until then they say so instead of showing made-up values. When a missing source appears later, the widget starts showing data without any change.

**Why does the size scale of my dashboard not change anything?**
The size scale (Design › Style) applies in presentation mode only. The editor and view mode render the dashboard at 100 %.

**Can I monitor several servers?**
Not yet. Each installation monitors the server it runs on.

**How do I change the language?**
*Settings › Appearance › Language*. English and German are included; translations are welcome.

**Is there a demo?**
Not yet; see the screenshots in the README.
