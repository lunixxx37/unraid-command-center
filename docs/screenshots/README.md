# Screenshot capture checklist

Screenshots must show the **real application**, never mock-ups. Capture them from a running installation and mask private data before committing.

## Setup

- Viewport 1600 × 1000, device pixel ratio 1 (the current set uses this size).
- Dark theme (default). One extra Overview capture in the light theme.
- Language: English.
- Let the dashboard run for at least 24 hours so charts have history.

## Privacy

Before saving, make sure the image does not show:

- public IP addresses, your domain names, e-mail addresses, MAC addresses
- server name, LAN IP addresses (blur or crop the status bar if needed)
- container, VM or share names you consider private
- notification topics, webhook URLs, tokens (the UI never shows them, but check browser extensions and URL bars)

Blur with a solid or pixelated overlay; do not rely on low resolution.

## Files

| File | Page | What to show |
|---|---|---|
| `overview.png` | Overview | default layout with live data |
| `overview-light.png` | Overview | light theme |
| `overview-wall.png` | Overview (kiosk, 2560 px) | wall profile |
| `hardware.png` | Hardware › CPU | thread heatmap, history |
| `storage.png` | Storage | array and pools, a disk drawer open |
| `network.png` | Network | throughput and connections table (mask IPs) |
| `traffic.png` | Traffic | 24 h or 7 d with top consumers |
| `geo-map.png` | Geo Map | 30 d, inbound (mask IPs in the side panels) |
| `docker.png` | Docker | cards view |
| `logs.png` | Logs | live stream with a filter |
| `security.png` | Security | state and checklist (mask IPs) |
| `alerts.png` | Alerts › Rules | rule editor |
| `settings.png` | Settings › Data sources | source overview |
| `custom-dashboard-editor.png` | Custom Dashboard › editor | library, canvas with live widgets and properties panel (not captured yet) |
| `custom-dashboard-presentation.png` | Custom Dashboard › presentation | a template in presentation mode with the control pill (not captured yet) |

Save as PNG, optimise (e.g. `oxipng -o 4`), and keep each file below 500 KB.
