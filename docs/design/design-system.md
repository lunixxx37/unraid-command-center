# Unraid Command Center – Design System "LEITSTAND"

Binding for the implementation. "Leitstand" is German for a control room; the name is kept as the name of the design language.

All server names, addresses, domains, workloads and figures in this document are **examples**. The app derives every name and value from live data. Example addresses use the documentation ranges (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`) and `example.com`.

**Related files**

| File | Role |
|---|---|
| `docs/design/design-system.md` | this document: rules, dimensions, layouts, behaviour |
| `docs/design/design-tokens.css` | all tokens as CSS variables, Tailwind v4 mapping, base utilities (the app imports its copy `web/src/styles/tokens.css`) |
| `docs/mockup/overview.html` | visual reference for Overview, app shell, status bar, sidebar, edit mode (button "Layout bearbeiten"), responsive down to phone width, light/dark toggle |
| `docs/mockup/geo.html` | visual reference for Geo Map with the four inbound access kinds |
| `docs/mockup/components.html` | building blocks and every no-data state (unavailable, empty, loading, error, stale, disconnected), dialog, toast, log rows, container card |

The mockups predate this English version: their labels are German and their sample values come from one example installation. They are a reference for look and feel only.

**Precedence on conflict:** design-system.md → design-tokens.css → mockups. Dimensions, colours and behaviour are taken from this document and the tokens.

**Not allowed:** a ready-made admin template, a component library with its own look (MUI, Ant, the default shadcn theme), Tailwind default colours, invented values. Headless building blocks for behaviour (dialog, popover, tabs, combobox, e.g. Radix Primitives) are allowed if they are styled entirely with the tokens.

---

## 1. Guiding idea and principles

**LEITSTAND** is the surface of a calm measuring instrument. The server is a single machine, not a data centre. The interface should therefore feel like a precise instrument panel: dark, cool surfaces, hairlines, numbers in tabular figures, and a single accent for everything that is live. Colour appears only when something deviates from normal.

| # | Principle | What it means for the implementation |
|---|---|---|
| 1 | **The measurement is the hero** | The number is the largest and brightest element of a panel. Labels, frames and icons step back (`text-3`, hairline). |
| 2 | **Honesty has a shape** | Anything that cannot be measured is hatched and labelled with the reason. Hatching occurs nowhere else. No value is estimated, interpolated or filled with 0. |
| 3 | **Calm when normal** | A healthy system is almost monochrome: greys plus cyan. Green appears only small (dot, pill). Yellow and red are reserved for deviations and therefore stand out at once. |
| 4 | **One plane, fine lines** | Panels lie flat on the background and are separated by 1 px lines, not by shadows. Only things that really float have depth (glass, shadow). |
| 5 | **Density with rhythm** | A lot of information, but on a strict 4 px grid, with fixed row heights and right-aligned numbers. No two font sizes that differ by only 1 px within the same panel. |
| 6 | **Motion is information** | Only what changes in the system moves: curves advance, numbers change, the live dot pulses. No decoration, no endless loops without meaning. |

**Five signature elements** (must be present in the app):

1. **Live mark:** a 24 px long, 1 px high accent line with a glow at the top left of every panel that is updated over WebSocket, plus the pulsing live dot in the panel header.
2. **Hatching:** 135° hairlines for "unavailable". As an area (whole panel), a pill, a bar segment, a table column, a map element.
3. **Measuring grid:** a 24 px dot grid in the app background with two very faint light fields. Once on the root element, never inside panels.
4. **Owner bracket:** groups (the threads of a VM, the disks of a mirror) get a thin coloured line with a label above the group.
5. **Instrument bar:** the status bar shows every quantity on two lines: uppercase label above, mono value below, separated by hairlines.

---

## 2. Colour system

All values are in `design-tokens.css`. This section defines their meaning. Hex values apply exactly.

### 2.1 Surfaces, lines, text

| Token | Dark | Light | Use |
|---|---|---|---|
| `--cc-bg-0` | `#06090E` | `#E9EDF2` | canvas behind the app, login |
| `--cc-bg-1` | `#090D13` | `#F1F4F8` | app background |
| `--cc-bg-2` | `#0C1118` | `#EAEEF3` | sunken: table header, input field, bar track |
| `--cc-surface-1` | `#0F151D` | `#FFFFFF` | panel |
| `--cc-surface-2` | `#141B25` | `#F6F8FB` | hover, tile inside a panel, active row |
| `--cc-surface-3` | `#1A2330` | `#FFFFFF` | tooltip, menu, active segment |
| `--cc-glass` | `rgb(15 21 29 / .72)` | `rgb(255 255 255 / .76)` | floating surfaces, only with blur |
| `--cc-line-1` | `rgb(150 175 210 / .09)` | `rgb(20 40 70 / .09)` | panel border, row separator |
| `--cc-line-2` | `… / .15` | `… / .15` | divider, input field, axis line |
| `--cc-line-3` | `… / .26` | `… / .28` | hover border, crosshair, threshold tick |
| `--cc-text-1` | `#E9EEF5` | `#0E1621` | values, headings (15.6:1 / 17.6:1) |
| `--cc-text-2` | `#AAB5C5` | `#3C4959` | body text, cells (8.7:1 / 9.3:1) |
| `--cc-text-3` | `#7C899B` | `#5D6A7C` | labels, units, axes (5.0:1 / 5.5:1) |
| `--cc-text-4` | `#566173` | `#97A3B3` | disabled, placeholder "–". **Never for information.** |

Contrast is measured against `surface-1`. Text in `text-3` is at least 11 px. `text-4` does not meet AA and may only colour decoration, placeholders and disabled elements.

### 2.2 Accent "Signal"

`--cc-accent` `#4FD8EB` (light `#0891B2`). It means: **live, selected, focused**. Use: live mark, live dot, active navigation, focus ring, primary button, main series in charts, selection frame. As a text colour only `--cc-accent-text` (light `#0B7285`, 5.3:1). The accent is not a status. A value never turns cyan because it is "good".

### 2.3 Status

| Status | Solid dark / light | Text dark / light | Icon (lucide) | Dot shape | Meaning |
|---|---|---|---|---|---|
| Normal | `#3DD68C` / `#1F9D5B` | `#5FE0A3` / `#17803D` | `circle-check` | filled circle | running, healthy, below threshold |
| Warning | `#F2B544` / `#D18A0C` | `#F5C468` / `#A85A07` | `triangle-alert` | diamond | threshold exceeded, act soon |
| Critical | `#FF5D6E` / `#DC3B4C` | `#FF7F8C` / `#C2283A` | `octagon-alert` | square | outage, data at risk, act now |
| Information | `#7AA2FF` / `#3B6FE0` | `#97B6FF` / `#2F5FD0` | `info` | filled circle | operation in progress, notice (e.g. parity check) |
| Off / unknown | `#7C899B` / `#7A8798` | `#9AA6B6` / `#5D6A7C` | – | hollow circle | stopped, powered off |
| Unavailable | hatching | `text-3` | `circle-slash` | – | no measurement possible |

**Rules**

1. Status colour never stands alone. Every status indication also has an icon **or** a word; dots have their own shape per status.
2. Areas are never filled solid with a status colour. Allowed: area `-bg` (11–13 % opacity) with inner line `-line`, a 2–3 px edge on the left, pill, dot, bar fill, threshold line.
3. Large numbers stay `text-1`. The status sits next to them as a pill. Exception: a number in status colour when it is the alarm itself (the "Critical 2" counter in the status bar).
4. Bars (fill level, utilisation) are accent cyan in the normal range, `warn` from the warning threshold and `crit` from the critical threshold. Thresholds are marked on the track as 1 px ticks in `line-3`.
5. "Information" raises no alarm and does not raise the system status.
6. "Unavailable" is not an error and is never yellow or red. An **error** (the source should deliver but does not) is `crit` or `warn` with the icon `unplug`.
7. In wall-display mode a panel with critical content additionally gets `--cc-glow-crit`. Otherwise there are no glowing frames in status colour.

### 2.4 Chart series

Fixed order and fixed meanings. A quantity has the same colour throughout the app.

| Token | Dark | Light | Fixed meaning |
|---|---|---|---|
| `--cc-series-1` | `#4FD8EB` | `#0891B2` | download, receive, read, total CPU, HTTP access |
| `--cc-series-2` | `#A78BFA` | `#7C5CE0` | upload, send, write, direct connection |
| `--cc-series-3` | `#F59E6C` | `#D9733A` | VMs (all VMs; graded by opacity 100/75/55 %) |
| `--cc-series-4` | `#6EE7A8` | `#1F9D63` | containers, "other containers + host OS" |
| `--cc-series-5` | `#F472B6` | `#D23F8C` | outbound connections on the Geo Map (`--cc-map-outbound`); otherwise only as rank 5 in top lists |
| `--cc-series-6` | `#7AA2FF` | `#3B6FE0` | cache/buffers, gateway ping |
| `--cc-series-7` | `#E5D06B` | `#A88A12` | first individually tracked heavy container (e.g. a media server), iowait |
| `--cc-series-8` | `#5EC4B6` | `#0F8A7C` | ZFS ARC |
| `--cc-series-9` | `#FF8A7A` | `#D9534A` | free |
| `--cc-series-10` | `#9FB3C8` | `#64748B` | "others", host, sum of the rest |

Rules: at most 8 series at once; the rest becomes "Others" (series 10). Series colours never occur in pills or as a status indication. Thresholds in a chart are dashed 1 px lines in `warn` or `crit` (dash 3, gap 4). Areas under lines: gradient from 22 % opacity at the top to 0 % at the bottom. Series are additionally named in legend and tooltip and, for monochrome output, distinguishable by dash style (series 2 and 3 may be dashed `6 3` in line charts when more than 4 lines are visible).

### 2.5 Heatmaps

- **Utilisation 0–100 %** (`--cc-heat-0…6`), boundaries: 5, 20, 35, 50, 70, 90 %. Text in the cell: `text-2` on steps 0–4, `text-on-accent` on steps 5–6 (light: `text-1` on 0–3, white on 4–6).
- **Temperature** (`--cc-temp-0…4`), boundaries per sensor kind:

| Sensor kind | Step 0 | 1 | 2 | 3 (warning) | 4 (critical) |
|---|---|---|---|---|---|
| CPU package, cores | < 45 °C | 45–60 | 60–80 | 80–95 | ≥ 95 |
| Mainboard | < 35 °C | 35–45 | 45–60 | 60–75 | ≥ 75 |
| HDD | < 30 °C | 30–38 | 38–45 | 45–55 | ≥ 55 |
| NVMe | < 40 °C | 40–50 | 50–60 | 60–70 | ≥ 70 |
| SATA SSD | < 35 °C | 35–42 | 42–50 | 50–60 | ≥ 60 |

The temperature scale colours only small elements (the 2 px edge of a sensor row, a cell of the sensor matrix). The number itself stays `text-1`.

### 2.6 Light mode

Same structure, different values (see tokens). Differences: panels are white on a light grey ground, get a very faint shadow instead of the bright top edge, and glows become 4 px rings without blur. Switched with `data-theme="light"` on `<html>`; the default is dark; the setting "System" follows `prefers-color-scheme`. Chart code reads chart colours from the CSS variables at runtime and re-applies them on change.

---

## 3. Typography and numbers

### 3.1 Typefaces (self-hosted)

| Role | Typeface | npm package | Use |
|---|---|---|---|
| UI | **Geist** (variable, 400–600) | `@fontsource-variable/geist` | text, labels, large key figures |
| Mono | **Geist Mono** (variable, 400–600) | `@fontsource-variable/geist-mono` | table values, IPs, ports, paths, logs, axes, times |

Include only the Unicode ranges `latin` and `latin-ext`. `font-display: swap`. If one of the packages cannot be installed, the only permitted substitute is `@fontsource-variable/inter` and `@fontsource-variable/jetbrains-mono`; then prepend those family names in `--cc-font-sans` and `--cc-font-mono`.

### 3.2 Scale

| Token | Size / line | Weight | Use |
|---|---|---|---|
| `text-2xs` | 11 / 16 px (0.6875 rem) | 500–600, uppercase, tracking 0.07 em | micro label, panel title, table header, axes (mono 400) |
| `text-xs` | 12 / 16 | 400 | sub-line, units, pill text (11 px), tooltip |
| `text-sm` | 13 / 18 | 400 | table cells, log rows, buttons (500), lists |
| `text-base` | 14 / 20 | 400 | body text, navigation, forms |
| `text-md` | 16 / 24 | 600 | dialog title |
| `text-lg` | 20 / 28 | 600, tracking −0.02 em | page title |
| `text-xl` | 24 / 28 | 500, −0.02 em | small key figure (KPI with two values) |
| `text-2xl` | 32 / 36 | 500, −0.03 em | key figure (KPI tile) |
| `text-3xl` | 44 / 48 | 500, −0.03 em | hero value (detail page header) |
| `text-4xl` | 64 / 64 | 500, −0.03 em | wall display only |

All sizes are in rem. From 2560 px width the root grows (18 px), from 3840 px to 27 px (see §5.5).

### 3.3 Figures

- **Utility `num`:** Geist Mono, `tabular-nums slashed-zero`. For every value in tables, lists, axes, tooltips and the status bar, and for IPs, ports, paths, timestamps.
- **Utility `val`:** Geist (sans), `tabular-nums`. For key figures from `text-xl` up. Large numbers in mono look like a typewriter; hence sans with tabular figures there.
- Number columns are right-aligned, with the same number of decimals within a column.
- A value change never alters the width: key figures get a `min-width` in `ch` for the longest expected number.

### 3.4 Units and locale-aware formats

The app supports **English (default)** and **German**. All formatting goes through one module (`@/lib/format`, built on `Intl.NumberFormat` and `Intl.DateTimeFormat`) and the component `<Value value unit />`; no component formats numbers itself. English uses `en-GB` conventions with a 24 h clock; German uses `de-DE`. Rounding rules, units and bases are identical in both locales; only separators, spacing and words differ.

The unit is its own `<span class="unit">` in `text-3`, 60 % of the number's size (100 % for values up to 14 px), spacing 0.18 em.

| Aspect | English (`en-GB`, default) | German (`de-DE`) |
|---|---|---|
| Decimal / thousands separator | point / comma: `1,284.5` | comma / point: `1.284,5` |
| Space before a unit in running text | narrow no-break space (U+202F): `42 °C`, `96.8 GB` | same: `42 °C`, `96,8 GB` |
| Per cent | no space: `77%` | narrow no-break space: `77 %` |
| Clock | 24 h, `16:19:42` | 24 h, `16:19:42` |
| Date | `17 Dec 2026`, short `Thu 17 Dec` | `17.12.2026`, short `Do., 17.12.` |
| Duration | `9 h 42 min`, `3 d 4 h`, `48 s` | `9 h 42 min`, `3 T 4 h`, `48 s` |
| Relative time (up to 24 h, then date) | `2 min ago`, `3 h ago` | `vor 2 min`, `vor 3 h` |
| Time-range labels | `1 h · 6 h · 24 h · 7 d · 30 d` | `1 h · 6 h · 24 h · 7 T · 30 T` |

Locale-independent rules (examples in English notation):

| Quantity | Format | Example |
|---|---|---|
| Per cent | < 10: one decimal, otherwise integer; in tables always one decimal | `1.9%`, `77%` |
| Temperature | integer | `42 °C` |
| RAM | base 1024, labelled "GB", one decimal | `96.8 GB` |
| Disks, shares | base 1000 as in Unraid, three significant digits | `7.2 TB`, `408 GB` |
| Network rate | bit/s, base 1000, automatically kbit/s, Mbit/s, Gbit/s | `48.2 Mbit/s`, `1.2 Gbit/s` |
| Data volume | bytes, base 1000 | `14.6 GB` |
| Disk I/O | MB/s, base 1000 | `148 MB/s` |
| Clock frequency | GHz, two decimals | `3.42 GHz` |
| Power | W, integer | `38 W` |
| Latency | ms, one decimal below 10 | `4.2 ms`, `38 ms` |
| Duration | the two largest units | `9 h 42 min` |
| No value | en dash in `text-4` | `–` |
| Grouped counter | multiplication sign | `×37` |

A value does not change its unit within one chart. Axes choose one unit for the whole range. Components that cache formatted text (memoised values, ECharts options) must depend on the active locale.

---

## 4. Dimensions

### 4.1 Spacing

4 px grid, tokens `--cc-space-*`: 0, 2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48, 64 px.

| Place | Value (comfortable) | compact |
|---|---|---|
| Page margin of the content | 20 px | 16 px |
| Gap between panels | 12 px | 8 px |
| Panel padding | 16 px sides, 12 px top, 16 px bottom | 12 px |
| Panel header | 40 px high | 36 px |
| Panel footer | 32 px high | 28 px |
| Table row | 36 px | 30 px |
| Log row | 26 px | 22 px |
| Control (button, field) | 32 px | 32 px |
| Chip, segment | 26 px | 26 px |
| Row of the widget grid | 56 px | 48 px |

Density "compact" is switched with `data-density="compact"` on `<html>`. On touch devices (`pointer: coarse`) hit areas are at least 44 × 44 px; the visible size stays.

### 4.2 Radii

3 px (heatmap cell, keyboard hint, bar segment), 5 px (square chip, icon button), 7 px (button, field, tile inside a panel), **10 px (panel)**, 14 px (dialog, login card), 999 px (pill, bar track). No other values.

### 4.3 Borders

Always 1 px. Panel: `line-1`. Input field and secondary button: `line-2`, on hover `line-3`. Divider inside a panel: `line-1`. Bottom of a table header: `line-2`. No double borders: if a bordered element sits flush inside a panel, its border is dropped on that side.

### 4.4 Shadows and glows

| Token | Use |
|---|---|
| `--cc-shadow-panel` | every panel: bright 1 px inner edge at the top plus a minimal drop shadow |
| `--cc-shadow-raised` | an element being dragged (widget in edit mode) |
| `--cc-shadow-popover` | tooltip, menu, toast |
| `--cc-shadow-dialog` | dialog, drawer, command palette |
| `--cc-glow-accent` | selected widget in edit mode, focused search field of the command palette |
| `--cc-glow-crit`, `--cc-glow-warn` | wall-display mode only, and the alert card of the highest active level |
| `--cc-focus-ring` | keyboard focus, identical everywhere |

### 4.5 Glass rules

Glass = `--cc-glass` plus `backdrop-filter: blur(16px) saturate(140%)` (utility `glass`).

**Allowed (exhaustive list):** status bar, sidebar, mobile bottom bar, drawer, dialog (24 px blur), command palette (24 px), tooltip/popover/menu only when above a chart or the map, toast, overlays on the geo map (at most 4), connection banner.

**Forbidden:** panels in the grid, tiles, table rows, list items, pills, chips, anything visible more than 8 times at once. Panels are opaque (`surface-1`).

At most 8 glass surfaces are visible at once. With `prefers-reduced-transparency`, with the setting "Reduce transparency", and when `backdrop-filter` is unsupported, glass surfaces become opaque (`surface-1`, blur 0). No `filter: blur()` effects on moving elements. Glows are `box-shadow`, never `filter`.

### 4.6 z layers

`sticky` 10 · `sidebar` 20 · `statusbar` 30 · `banner` 35 · `drawer` 40 · `dialog` 50 · `popover` 60 · `toast` 70 · `tooltip` 80 · `palette` 90. No free z values in code.

---

## 5. Layout shell

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ STATUS BAR 48 px (glass, sticks to the top, full width)                      │
├────────────┬─────────────────────────────────────────────────────────────────┤
│ SIDEBAR    │ [connection banner, only on trouble, 36 px]                     │
│ 232 px     │ PAGE HEADER 56 px: title · sub-line ····· filters · time range  │
│ (64 px     │ ┌──────────┐ ┌──────────┐ ┌─────────────────────┐               │
│ collapsed) │ │ panel    │ │ panel    │ │ panel               │  grid,        │
│ glass,     │ └──────────┘ └──────────┘ └─────────────────────┘  gap 12       │
│ sticky     │ ┌───────────────────────┐ ┌─────────────────────┐               │
│            │ │ panel                 │ │ panel               │               │
└────────────┴─┴───────────────────────┴─┴─────────────────────┴───────────────┘
```

### 5.1 Breakpoints

| Name | Width | Device | Sidebar | Grid columns (pages) | Root font |
|---|---|---|---|---|---|
| `xs` | < 640 px | phone | bottom bar | 4 | 16 px |
| `sm` | 640–1023 | tablet portrait | bottom bar | 8 | 16 px |
| `md` | 1024–1439 | laptop, tablet landscape | collapsed 64 px | 12 (Overview: 8 up to 1279, then 12) | 16 px |
| `lg` | 1440–1919 | desktop | expanded 232 px | 12 | 16 px |
| `xl` | 1920–2559 | Full HD, ultrawide | expanded | 16 | 16 px |
| `2xl` | 2560–3839 | QHD, wall display | expanded | 24 | 18 px |
| `3xl` | ≥ 3840 | 4K wall display | expanded | 24 | 27 px |

Content always uses the full width (no `max-width`); exceptions: Settings forms (56 rem), login (26 rem) and a Custom Dashboard whose layout width is *Constrained* (custom-dashboard.md §8.6). Because of the root font size, 3840 × 2160 has the same arrangement as 2560 × 1440, only 1.5 times larger. This is intended: a 4K wall display is read from a distance.

### 5.2 Status bar (always visible)

Height 48 px, glass, bottom hairline. Cells have two lines (label `text-2xs` uppercase, value 13 px `num`), padding 16 px, separated by `line-1`.

```
┌────────────┬─────────┬────────┬────────┬───────────────┬──────────┬─────────────┬────────┬ ··· ┬────────────────┬─────────┬──────────┐
│ ▣ tower    │ SYSTEM  │ UPTIME │ CPU    │ GPU TEMP      │CONTAINERS│ CONNECTIONS │CRITICAL│     │ ⌕ Search … ⌃K  │ ● Live  │ 16:19:42 │
│ 192.0.2.10 │ ⚠ 3 w.  │ 9 h 42 │ 54 °C  │ 54 °C = CPU p.│ 24 / 29  │ 312         │ ● 0    │     │                │   2 s   │ Thu 17Dec│
└────────────┴─────────┴────────┴────────┴───────────────┴──────────┴─────────────┴────────┴─────┴────────────────┴─────────┴──────────┘
```

| Cell | Content | Behaviour |
|---|---|---|
| Brand | mark 28 px, server name (600), IP (`num`, `text-3`). Width = sidebar width | click → Overview |
| System | pill with the highest active level: "Operating normally" (ok), "3 warnings" (warn), "1 critical" (crit). Information does not count | click → Alerts |
| Uptime | `9 h 42 min` | tooltip: boot time |
| CPU temp | package temperature. From the warning threshold a diamond in front and the number in `warn-text` | click → Hardware › Sensors |
| GPU temp | the GPU's own sensor if one exists. For an integrated GPU without a sensor: the CPU package value with the suffix "= CPU package" in `text-3`. If the only discrete GPU is passed through to a VM: tooltip "The discrete GPU is passed through to a VM. No host telemetry." If no GPU temperature exists at all: `–` with a hatched pill | click → Hardware › GPU |
| Containers | `24 / 29` (running / total) | click → Docker |
| Connections | number of active TCP/UDP connections | click → Network › Connections |
| Critical | number of critical alerts. 0: green dot + `0` in `text-1`. > 0: red square + number in `crit-text`; the bottom line of the status bar becomes 1 px `crit` | click → Alerts, filtered |
| Search | field 240 px, opens the command palette | `Ctrl+K` |
| Live | live dot + "Live · 2 s" (interval). Paused: hollow dot + "Paused". Disconnected: `wifi-off` + "Disconnected" in `warn-text` | click pauses/resumes |
| Clock | server time `num` 15 px, date below | tooltip: time zone |

Hiding order when space is short (first to go): Connections, GPU temp (< 1440), search field becomes an icon button (< 1440), Containers, CPU temp (< 1024), Uptime, Critical, Live (< 640). On a phone the brand, system pill and clock remain; tapping the bar opens a sheet from the top with all cells as a two-column list.

### 5.3 Sidebar

Glass, sticks below the status bar, padding 12 px / 8 px. Items 36 px high, radius 7 px, icon 18 px (`lucide`, stroke 1.6), text 14 px, on the right a keyboard hint in `text-4` (11 px mono) or a counter pill.

| # | Area | Icon | Key | Group |
|---|---|---|---|---|
| 1 | Overview | `layout-dashboard` | `1` | Situation |
| – | Custom Dashboard | `layout-template` | `D` | Situation (below Overview; a 6 px accent dot while a draft has unsaved changes) |
| 2 | Hardware | `cpu` | `2` | System |
| 3 | Network | `network` | `3` | |
| 4 | Traffic | `activity` | `4` | |
| 5 | Geo Map | `globe` | `5` | |
| 6 | Docker | `box` | `6` | Workloads |
| 7 | VMs | `monitor` | `7` | |
| 8 | Storage | `hard-drive` | `8` | |
| 9 | Logs | `scroll-text` | `9` | Oversight |
| 10 | Security | `shield` | `0` | |
| 11 | Alerts | `bell` | `A` | counter pill of the highest level |
| 12 | Services | `circle-check-big` | `S` | |
| – | Settings | `sliders-horizontal` | `,` | pinned at the bottom |

Groups are separated only by a hairline, without a heading. Navigation names are English in every locale.

**Why VMs is its own area:** VMs reserve their memory and pinned threads permanently and are typically the largest consumers on a host that runs them; they are the counterpart of Docker. Under Hardware they would be two clicks deep, under Services misplaced (Services checks reachability). Hardware still shows **who owns** threads and RAM and links to VMs.

- **Active:** surface `surface-2`, inner line `line-1`, text `text-1`, icon in accent, a 2 px accent stroke at the left sidebar edge.
- **Collapsed (64 px):** icons only, centred, tooltip on the right with name and key, counter as a 16 px dot at the top right of the icon. Toggle with the button in the footer or `Ctrl+B`. The state is stored. Below 1440 px collapsed is the default.
- **Footer:** tile "Data sources 21 / 26" with a segment bar (green = active, yellow = limited, hollow = not present), click → Settings › Data sources. Below it Settings.
- **Mobile (< 1024):** bottom bar 56 px, glass, 5 items: Overview, Docker, Alerts (with counter), Logs, More. "More" opens a sheet from the bottom with all 14 areas as a three-column icon grid (Custom Dashboard is the second entry). Active item: a 24 px accent stroke at the top.

### 5.4 Page header

56 px, not sticky (the status bar is). Left: title `text-lg` and sub-line 13 px `text-3`. Right, in this order: area-specific filters (chips), time-range switch (segmented control), actions (buttons). On a phone the right group wraps to a second line and scrolls horizontally.

### 5.5 Wall-display and kiosk mode

Start: button "Kiosk" in the page header, key `F`, or URL parameter `?kiosk=1` (for autostart on a wall display). End: `Esc` or `F`. On Custom Dashboard pages `F` starts presentation mode instead, and `?kiosk=1` there redirects to presentation of the addressed or default dashboard (custom-dashboard.md §2.1, §2.2).

- Sidebar and page header disappear. The status bar stays, without the search field.
- Overview uses the layout profile "Wall" (its own storable layout per breakpoint, default see §8.3). At 2560 × 1440 and 3840 × 2160 the default layout fits on the screen without scrolling (17 grid rows).
- Additional scale 100 / 125 / 150 % (`data-kiosk-scale`) for larger viewing distances.
- Optional tour: selected areas rotate every 30 / 60 / 120 s. Progress as a 2 px accent line at the bottom edge of the screen. Any input pauses the tour for 60 s.
- Nothing depends on hover. The mouse pointer disappears after 5 s of rest.
- On a critical alert: banner below the status bar (40 px, `crit-bg`, text 16 px), affected panel with `--cc-glow-crit`. No sound.
- Burn-in protection: every 10 min the whole content is shifted by 2 px (cycle of 4 positions).
- Keep the screen awake through the Screen Wake Lock API where available.

---

## 6. Components

All components live under `src/components/ui/` and know no domain logic. States of every data component: `ready`, `loading`, `empty`, `unavailable`, `error`, `stale`.

### 6.1 Panel

```
┌──▔▔▔─────────────────────────────────────────────┐  ▔▔▔ live mark (24 × 1 px, variant live only)
│ TITLE ● meta text ············· [legend] [⋯] [›] │  header 40 px, bottom hairline
├──────────────────────────────────────────────────┤
│ content (padding 12/16/16)                       │
├──────────────────────────────────────────────────┤
│ ⓘ footnote ····························· link › │  footer 32 px, optional
└──────────────────────────────────────────────────┘
```

- Surface `surface-1`, border `line-1`, radius 10 px, `--cc-shadow-panel`, `overflow: hidden`.
- Title: 11 px, 600, uppercase, tracking 0.07 em, `text-2`. Meta: 11 px `text-3`. Right: legend, icon buttons 28 px. The `chevron-right` arrow leads to the detail page (drill-down).
- Footer: 11 px `text-3`, for source notes, limitations and one link on the right in `accent-text`.

| Variant | Difference |
|---|---|
| `default` | as described |
| `live` | live mark + live dot in the header. For everything that runs over WebSocket |
| `kpi` | no header, height 2 grid rows, whole tile clickable, hover: border `line-3`, surface `surface-2` |
| `inset` | tile inside a panel: `surface-2`, inner line `line-1`, radius 7 px, no shadow |
| `status` | 3 px inner edge on the left in status colour (alert card) |
| `unavailable` | the content is a hatched block (§6.20) |
| `flush` | content without padding (table, map, log stream) |

Panels have no hover effects unless they are clickable as a whole (`kpi`).

### 6.2 KPI tile

```
┌──▔▔▔──────────────────────────────┐
│ CPU · <MODEL>         [✓ Normal]  │  label 11 px uppercase · status pill right
│                                   │
│ 23%                 ╱╲_╱‾╲_╱‾‾    │  value 32 px (val) · sparkline 42 % width, 44 px high
│ 54 °C · 38 W · Load 4.21          │  sub-line 12 px, numbers in num
└───────────────────────────────────┘
```

Grid: 2 columns (`1fr` / 42 %), 3 rows (16 px / `1fr` / auto), padding 12 / 16 px. Variants: with sparkline, with bar and threshold ticks (RAM), with two values side by side in `text-xl` (network ↓ ↑), with a mini bar list (Storage), with a status matrix (containers). Without data: value `–` in `text-4`, below it a hatched pill with the reason.

### 6.3 Ring (gauge)

SVG, 270° arc (opening at the bottom), stroke 6 px at 104 px diameter, round caps. Track `bg-2`, value in accent, from the threshold `warn` / `crit`. Thresholds as 2 px ticks on the outside. In the centre the value (`val`, 24 px) and label (11 px). Value change: `stroke-dasharray` over `--cc-dur-value`. Use sparingly: Hardware header (CPU, RAM, integrated GPU), VM card. No needle gauge, no 3D.

### 6.4 Sparkline

Own canvas (not ECharts). 40–60 points, line 1.25 px in series colour, area with a gradient 20 % → 0 %, no axes, no grid, no tooltip. With live data the last point gets a 4 px dot. Height 24 px (table), 44 px (KPI). New values push the curve to the left (see §9.3). Scaling: fixed 0–100 for percentages, otherwise minimum–maximum of the window with 10 % headroom.

### 6.5 Time-series chart (ECharts)

```
 100% ┤ ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄  ← threshold 90 %, dashed warn
   75 ┤                       │ ┌──────────────────┐
   50 ┤         ╱╲            │ │ 17 Dec · 16:02:40│  tooltip: surface-3, popover shadow
   25 ┤  ╱╲__╱‾‾  ╲___╱‾╲____╱│╲│ ■ CPU total 61.4%│
    0 ┼────────────────────────┼─╲──────────────────●  ← live head at the last point
      15:20   15:40   16:00   16:20
```

- **Axes:** labels 11 px mono `text-3`. Y axis without a line, at most 5 labels, the unit only on the topmost. X axis with a line `line-2`, time format by range: up to 24 h `HH:mm`, 7 d weekday + `HH:mm`, 30 d day + month (locale-formatted).
- **Grid:** horizontal only, 1 px solid `--cc-grid`, 4 sections. Plot border left and bottom `line-2`.
- **Lines:** 1.5 px (main series 1.75 px), `smooth: 0.25` with `smoothMonotone: 'x'`, no symbols (`showSymbol: false`), round caps. Area only for the main series or in stacked charts.
- **Live head:** a 6 px dot in series colour with a 3 px ring in `surface-1` and a soft glow at the last data point of the main series. Only in live windows.
- **Crosshair:** vertical line 1 px `line-3`. Points on all series 4 px.
- **Tooltip:** own HTML formatter, styled like a popover: `surface-3`, radius 7 px, padding 8 / 10 px, minimum width 176 px. Header: timestamp in mono `text-3`. One row per series: colour square 8 px, name, value right-aligned `num` `text-1`. Additional quantities (temperature) in `text-3`. Follows the pointer at 12 px distance and stays inside the plot.
- **Legend:** in the panel header on the right, 12 px, stroke 10 × 2 px in series colour. A click hides the series (the entry becomes `text-4`, stroke hollow); a double click isolates it.
- **Time-range switch:** segmented control in the page header (applies to all charts of the page) or in the panel header (applies only there, then with a small chain icon "unlinked").
- **Zoom:** dragging in the plot selects a range (selection area `accent-bg` with border `line-accent`); a double click resets. On long ranges (from 24 h) additionally a 20 px overview strip (`dataZoom`) below the plot.
- **Gaps:** missing measurements are not connected (`connectNulls: false`). A gap of more than 3 intervals gets a hatched band over the full plot height with the tooltip "No data 02:14–06:37 (server unreachable)".
- **Event markers:** vertical 1 px lines in `info` with a small flag at the top for reboot, parity-check start, container crash. Can be switched off.
- **Mirrored (network):** download above the zero line, upload below, zero line `line-3`, Y labels positive on both sides.

Technical requirements for smooth live charts are in §9.3.

### 6.6 Per-thread heatmap

Two forms:

1. **Snapshot (widget, Hardware):** one cell per logical CPU, in rows by core type where the CPU has several (row "P" performance threads, row "E" efficiency threads; a single row on homogeneous CPUs). Cells are grouped by owner; each group has an owner bracket (11 px label, below it a 1 px line in owner colour: host `line-3`, VMs `series-3`, a group shared with a pinned container `series-7`). Exclusively pinned groups carry a lock icon. Cell: height 34 px, radius 3 px, gap 3 px, thread number 8 px top left, utilisation 11 px mono centred, colour from the utilisation scale. Tooltip: "Thread 8 · P-core 4 · 93% · 4.61 GHz · owned by VM <name> (exclusive)".

   Example for a 20-thread hybrid CPU with three running VMs:

   ```
        Host · Docker   🔒 VM A · exclusive
   P   [0 38][1 31]    [2 64][3 58][4 81][5 77][6 22][7 18][8 93][9 88][10 41][11 36]
        VM B                     VM C · media server
   E   [12 8][13 5][14 11][15 6] [16 22][17 18][18 35][19 27]
       0% ▁▂▃▄▅▆▇ 100%                        Clock 3.42 GHz · governor performance
   ```

2. **History (Hardware):** ECharts heatmap, one row per thread (grouped with a 6 px gap between owners, owner on the left as a bracket), X = time in 60 columns of the selected range. Cells without gaps, colour from the same scale.

The thread → owner mapping comes from the libvirt pins and the containers' `cpuset` values, never from a fixed list. If the pins of powered-off VMs overlap, the bracket shows running owners only.

### 6.7 Bars and top lists

- **Bar:** track 6 px high, radius 999, `bg-2` with inner line `line-1`. Fill accent, or status colour from the threshold. Threshold ticks 1 px `line-3`. Width change over `--cc-dur-value`.
- **Split bar:** several segments without gaps (composition by kind), 6 px high, radius 2 px.
- **Budget bar (RAM):** segments proportional to each consumer's maximum, 2 px gap, 28 px high, radius 3 px. Each segment: inner line in the consumer's colour (55 %), inner fill up to current usage (34 % opacity, right edge 1.5 px solid), label 11 px if wide enough. Permanently reserved segments (VMs without ballooning) are always fully filled and carry a lock in the legend.
- **Top list:** row 30 px: rank or status dot, name (`text-1`), bar (relative to the largest value in the list), value `num` right-aligned. At most 8 rows, then "Show all".

### 6.8 Table

- Header: 30 px, `bg-2`, sticky, 11 px uppercase `text-3`, bottom line `line-2`. Sortable columns show an arrow on hover, in accent when active. A click cycles ascending, descending, off.
- Row: 36 px (compact 30), line `line-1`, hover `surface-2`, selected `accent-bg` with a 2 px accent edge on the left. First column `text-1`, the rest `text-2`. Numbers right-aligned `num`.
- Cell padding 12 px. Text is truncated with an ellipsis, the full value in the tooltip. IPs and ports can be copied with a click (tooltip "Copied").
- **Filter:** bar above the table in the panel header: search field (full text over all columns, 200 ms debounce), filter chips per column, counter "312 of 1,480". Active filters as removable chips.
- **Virtualisation:** from 100 rows (`@tanstack/react-virtual`), fixed row height, 10 rows overscan.
- **Column without a data source:** stays visible, header with `circle-slash`, all cells hatched and empty, the header tooltip gives the reason. Reduced to 64 px width by default.
- **Narrow (< 640 px):** the table becomes a card list: one tile per row with two lines, the two most important columns large, the rest as `label value` pairs. Which columns those are is stated per area in §7.
- Empty table: empty state (§6.20) in the table body; the header stays.

### 6.9 Status pill, dot, counter

- **Pill:** height 20 px, radius 999, padding 6 / 7 px, icon 12 px (stroke 2), text 11 px 500. Surface `-bg`, inner line `-line`, text `-text`. Variants ok, warn, crit, info, off, na (hatched).
- **Dot:** 8 px, shape per status (§2.3). In lists and tables instead of a pill when space is tight; the word is then in the tooltip and, for screen readers, as hidden text.
- **Counter:** height 18 px, minimum width 20 px, mono 11 px, in status colour. For navigation and panel headers.
- **Status matrix:** squares 10 px, gap 3 px, radius 2 px: running filled green, stopped hollow, error filled red. Order: running, stopped, error. Tooltip per square with the name.

### 6.10 Disk visualisation

Every disk has a glyph (28 × 16 px, stroke 1.2 px, `text-3`) that shows its type:

```
HDD  ┌──────────┐   NVMe ┌─────────────╲   SSD ┌────────┐   Flash ┌──────┬──┐
     │ (◎)   ╱  │        │ │ ─── ──    ╱       │        │         │      │  │
     └──────────┘        └─────────────        │ ───  ─ │         └──────┴──┘
     platter + arm       M.2 stick             └────────┘         USB stick
```

- **Row (widget, lists):** glyph · name + size/type (`text-3`) · temperature · fill bar with ticks at 80 and 90 % + per cent · I/O rate (`R 148 MB/s` or `W 12.4 MB/s`, whichever is larger).
- **Card (Storage):** glyph 56 × 32 px; during activity a 3 px dot in the glyph blinks in time with the I/O (at most 2 Hz, cyan read, violet write). Plus role, model, serial number (mono, truncated), temperature with temperature edge, SMART pill, fill bar, read/write rate with sparklines, power-on hours, error counter.
- **Groups:** mirror members sit side by side under an owner bracket "ZFS mirror · <pool> · ONLINE". Parity and data disks sit under "Array". Parity has no fill bar; it says "no usage (parity)" in `text-3`.
- **No sensor** (e.g. the boot flash drive): temperature `–` in `text-4`, tooltip "no temperature sensor".
- **SMART attributes (drawer):** table ID, attribute, value, worst, threshold, raw value, assessment. Notable attributes (reallocated, pending, CRC, NVMe wear, media errors) pinned at the top with a pill.

### 6.11 Container card and row

```
┌────────────────────────────────────────────────┐
│ [▢] media-server                 [✓ running]   │  icon tile 32 px, name 14 px 500, status pill
│     vendor/image · host                        │  image + network, mono 11 px text-3
│ CPU      RAM       NET        UPTIME           │  micro labels
│ 14.2%    2.9 GB    –          9 h 41           │  values mono 14 px text-1
│ ▬▬▬▬▬▬▬▬▬▬▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭|        │  RAM relative to the limit (tick = limit)
│ :32400 · limit 8 GB · 0 restarts    [▤][↻][■]  │  footer: ports, limit, restarts · actions
│ [⊘ Network not separable (host network)]       │  limitation as a hatched pill
└────────────────────────────────────────────────┘
```

Card states: running (ok), stopped (off, values `–`, action "Start"), crashed (crit, exit code and time instead of uptime, 3 px red edge on the left), restarting (info, skeleton in the values), unhealthy (warn, health text). A health check appears as a second pill, only if the container has one. Actions are 28 px icon buttons with a tooltip; while an action runs, the icon spins and all actions of the card are locked.

### 6.12 Log row

Height 26 px, mono 13 px, columns: time (84 px) · severity (76 px) · source (120 px) · message (rest, single line, truncated) · counter.

| Severity | Appearance |
|---|---|
| DEBUG | label `text-4`, message `text-3`, no edge |
| INFO | label `info-text` with icon, message `text-2` |
| WARNING | label `warn-text` with icon, message `text-1`, 2 px left edge `warn` |
| ERROR | label `crit-text` with icon, message `text-1`, edge `crit`, surface `crit-bg` |
| CRITICAL | label white on `crit` (filled tag), message `text-1` 500, edge, surface and inner line `crit-line` |

- **Grouping:** the same message (after removing numbers, IPs, PIDs) within the window becomes one row with the counter `×37` on the right. Expanding shows the single rows indented.
- **Anomaly:** tag "UNUSUAL" in front of the message (10 px uppercase, frame in `series-2`). Violet is deliberately not a status colour: an anomaly is an observation, not a judgement. The tooltip gives the reason ("This source usually reports 0–2 per hour, now 14").
- **Search hit:** highlighted with `accent-bg`, text `accent-text`.
- A click opens the detail view (drawer): the full message wrapped, all fields, 5 rows of context before and after, buttons "Copy", "Only this source", "Hide similar".

### 6.13 Event-stream entry

For Overview and Security. A row with three columns: time (mono 11 px `text-3`, 60 px) · icon 14 px in status colour · text 13 px: source as a mono prefix in `text-3`, then the message in **plain language** in the active locale (not the raw log line), counter `×14` as a small tag. Separator `line-1`. A new entry slides in from the top (§9.2). Click → Log Center, filtered to this event.

### 6.14 Alert card

Panel variant `status`. Icon 18 px in status colour · title 14 px 500 `text-1` · description 13 px `text-2` with measured value and threshold · meta line 11 px: level pill, rule name, "since 02:09 · 5 min", channels ("→ ntfy") · actions: "Acknowledge" (secondary), "Mute 1 h" (tertiary), jump to the cause (tertiary with arrow). Compact form for widgets: two lines without actions, `surface-2`, 2 px edge. Acknowledged alerts: icon becomes hollow, card at 70 % opacity, suffix "acknowledged 16:20".

### 6.15 Dialog and confirmation

Centred, width 480 px, radius 14 px, glass with 24 px blur, `--cc-shadow-dialog`, backdrop `--cc-scrim`. Title 16 px 600 with icon, text 13 px, fact list in a sunken tile (`bg-2`), buttons on the right: "Cancel" (tertiary, with `Esc` hint), action (danger style for stop/restart). On opening, focus is on "Cancel". `Enter` does **not** trigger the action unless the focus is on the action button. Close with `Esc` or a click on the backdrop. Focus is trapped in the dialog and returns to the trigger afterwards.

### 6.16 Drawer

From the right, width 560 px (from `2xl` 640 px; < 640 px full width from the bottom as a sheet at 92 % height), glass, radius 14 px on the left side, `--cc-shadow-dialog`. Header 56 px: title, status pill, actions, close. Below it tabs. Content scrolls; header and tabs stick. The page content stays usable and is not dimmed (except on mobile). `Esc` closes. The selection is in the URL (`/docker?c=<name>&tab=logs`).

### 6.17 Toast

Bottom right, 16 px offset, width 352 px, glass, radius 10 px, icon in status colour, title 13 px 500, addition 12 px `text-3`. At most 3 at once; they disappear after 5 s (errors: 10 s; they stay on hover). Only for results of the user's own actions and connection changes. Alerts do not appear as toasts but in the status bar and in Alerts.

### 6.18 Search field, filter chips, segmented control, tabs, buttons

- **Search field:** 32 px, `bg-2`, border `line-2`, magnifier 14 px, placeholder `text-3`. Focus: accent border, 3 px ring `accent-bg`. A clear button appears with content. The key `/` focuses the page's search field.
- **Chip:** 26 px, radius 999, border `line-2`, 12 px. Active: `accent-bg`, border `line-accent`, text `accent-text`. Removable with an `x` 12 px. Chips with a counter: the number in mono after the text.
- **Segmented control:** track `bg-2` with border `line-1`, padding 2 px, radius 7 px. Segment 26 px, 12 px 500, `text-3`. Active: `surface-3`, `text-1`, inner line `line-2`. The active area slides in `--cc-dur-2`. Arrow keys switch.
- **Tabs:** a row with a bottom line `line-1`, spacing 20 px, 13 px. Active `text-1` with a 2 px accent stroke. For sub-pages in drawers, Alerts, Settings.
- **Buttons:** 32 px, radius 7 px, 13 px 500. Primary: accent surface, text `text-on-accent`. Secondary: `surface-1`, border `line-2`. Tertiary: no border, `text-2`. Danger: `crit-bg`, border `crit-line`, text `crit-text`. Icon button: 28 px, radius 5 px. Disabled: 45 % opacity, tooltip with the reason.
- **Keyboard hint (`kbd`):** mono 11 px, border `line-2`, radius 3 px.

### 6.19 Availability bar

Row 40 px: status dot · name · 90 segments (gap 1 px, height 24 px, radius 1.5 px) · availability in % · response time. Segment = range ÷ 90. Colour: green all checks ok, yellow partly or slow, red down, hollow no check (the Command Center was not running). Tooltip per segment: time span, checks ok/total, mean response time. On a phone 30 segments.

### 6.20 No-data states

Six states that must never be confused. Reference: `mockup/components.html`.

| State | When | Appearance |
|---|---|---|
| **Loading** | first data not there yet | skeleton in the shape of the later content: blocks `surface-2` with a travelling shimmer (1.6 s). Show after 150 ms at the earliest so that fast responses do not flicker. Never spinners in panels |
| **Empty** | the source delivers, but nothing matches | centred: icon 18 px `text-3`, sentence 14 px `text-1`, condition 13 px `text-3`, button "Reset filters". For "No active alerts": a green tick and the sentence, no button |
| **Unavailable** | technically not measurable, permanently | **hatched block:** tile with the utility `hatch`, inner line `line-2`, radius 7 px. Inside: icon tile 36 px, title 14 px 500 `text-1` (what is the matter), sentence 13 px `text-2` (why), list "Reason" / "Instead" 12 px, optional link. In the panel header a hatched pill |
| **Value unavailable** | a single value in an otherwise filled panel | value `–` in `text-4`, next to or below it a hatched pill with 2–3 words ("not measurable"), tooltip with the full sentence |
| **Error** | the source should deliver but does not | pill `crit` "Source not responding" in the header. In the content: icon `unplug` + title in `crit-text`, one sentence, a technical line in mono (error code, file, since when), button "Retry". Other panels remain untouched |
| **Stale** | last value older than 3 intervals | content stays, but at 55 % opacity and half saturation; live dot and live mark disappear; pill `warn` "As of 16:12:04" in the header |

**Limited source** (delivers, but incompletely): data as normal, plus one sentence with an `info` icon in the panel footer, e.g. "This container uses the host network, so its traffic is counted under 'Host'."

**Substitute value** (the value comes from another sensor): value as normal, followed by a pill `off` "= CPU package".

### 6.21 Connection banner

Between status bar and page header, 36 px, full content width, radius 7 px, `warn-bg` with an inner line. Text: "Connection to the server lost · Retrying in 4 s · last data 16:19:42", on the right "Connect now". During the disconnection all live panels count as stale. After 60 s without a connection the banner becomes `crit`. On reconnection: the banner turns green for 2 s ("Reconnected"), then disappears.

### 6.22 Command palette

`Ctrl+K`. Centred in the upper third, width 640 px, glass with 24 px blur, radius 14 px. Search row 48 px, result list of at most 9 rows of 36 px, grouped: areas, containers, VMs, disks, services, actions ("Restart <container>", "Switch theme", "Kiosk mode"), recently used. Each row: icon, name, kind on the right in `text-3`, keyboard hint. Destructive actions lead to the confirmation dialog. Footer with hints `↑↓ select · ↵ open · Esc close`.

---

## 7. Areas

Wireframes show the `xl` grid (1920 px, 16 columns). Notations such as `10×6` mean columns × grid rows (row 56 px, gap 12 px). For `lg`/`md` (12 columns) widths are converted proportionally (16 → 12, 10 → 7, 6 → 5, 8 → 6, 4 → 4, 5 → 4); deviations are stated. `2xl`/`3xl` (24 columns): widths × 1.5, rows are placed side by side where stated. All areas except Overview have fixed layouts (no moving). Names, counts and figures in the wireframes are examples.

### 7.1 Overview

A freely customisable widget grid. Fully described in §8. Reference: `mockup/overview.html`.

### 7.2 Hardware

Page header: anchor tabs "CPU · RAM · GPU · Sensors" (they jump; the page is one continuous run), time range 1 h / 6 h / 24 h / 7 d.

```
┌ HEADER STRIP 16×2: (ring CPU 23%) Load 4.21·3.88·3.52 │ clock Ø 3.42 GHz │ package 54 °C │ power 38 W │ governor performance · turbo on ┐
┌ CPU HISTORY 10×6 (live) ────────────────────────┐ ┌ THREADS 6×6 (live) ─────────────────────────┐
│ stacked area by owner:                          │ │ large snapshot: cells 48 px, each with      │
│ host/Docker · one band per running VM           │ │ utilisation + clock, owner brackets;        │
│ threshold 90 %, event markers                   │ │ below it legend and owner table:            │
└─────────────────────────────────────────────────┘ │ threads · Ø load · exclusive yes/no → VMs   │
┌ THREAD HISTORY 10×5 ────────────────────────────┐ └─────────────────────────────────────────────┘
│ heatmap, one row per thread × time              │ ┌ TEMPERATURE AND POWER 6×5 ──────────────────┐
└─────────────────────────────────────────────────┘ │ line package °C (left), area watts (right)  │
                                                    └─────────────────────────────────────────────┘
┌ RAM BUDGET 9×6 (live) ──────────────────────────┐ ┌ RAM HISTORY 7×6 ────────────────────────────┐
│ as the widget (§8), plus a table per consumer:  │ │ stacked: VMs · containers · ARC · cache/    │
│ now · maximum · 24 h peak · sparkline           │ │ buffers · free. Thresholds 85 % and 92 %    │
│ footer: swap note (only if the host has none)   │ │ figures: used · free · cache · buffers      │
└─────────────────────────────────────────────────┘ └─────────────────────────────────────────────┘
┌ INTEGRATED GPU 8×5 (live) ──────────────────────┐ ┌ DISCRETE GPU 4×5 ──────┐ ┌ SR-IOV 4×5 ────────┐
│ ring utilisation (from RC6) · clock act/req/max │ │ ▨▨ hatched block ▨▨   │ │ virtual functions: │
│ engines as 5 bars: Render · Video ·             │ │ "Passed through to    │ │ address, used by   │
│ VideoEnhance · Blitter · Compute                │ │ VM <name>"            │ │ (container or VM)  │
│ throttle reasons as pills (none = "none")       │ │ reason · instead      │ │                    │
│ power: – [⊘ not measurable]                     │ │ → open VM             │ │                    │
│ temperature: 54 °C [= CPU package]              │ │                       │ │                    │
└─────────────────────────────────────────────────┘ └───────────────────────┘ └────────────────────┘
┌ SENSORS 16×7 ────────────────────────────────────────────────────────────────────────────────────┐
│ groups with owner brackets: CPU (package + cores as a cell matrix) · mainboard (unnamed sensors  │
│ as "Sensor 1–n", with the footnote "the board provides no names") · ACPI · disks · fans          │
│ per sensor: temperature edge · name · value · min/max 24 h · sparkline                           │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Priority:** RAM budget and CPU history before everything else. On `lg`/`md`: CPU history 7, threads 5; RAM budget 6, RAM history 6; integrated GPU 6, discrete GPU 3, SR-IOV 3.
- **GPU panels follow the hardware found.** One panel per GPU. A GPU with host telemetry gets a full panel (utilisation, memory, temperature, power, as far as the driver reports them). The SR-IOV panel appears only when virtual functions exist.
- **Passed-through GPU:** its own panel of the same size as a GPU panel, not a hidden note. Title "GPU · <model>", pill "No host telemetry", hatched block with the reason (PCI passthrough `<pci address>` → VM <name>), "Instead: read the values inside the VM (e.g. `nvidia-smi`)", the VM's status pill and a link to the VM. If the VM is off, the title reads "Bound to VM <name> (VM is off)".
- **Integrated GPU engines:** if the tool only reports the physical function's view, the panel footer says: "Load on SR-IOV virtual functions may not be included."
- **Integrated GPU without its own power counter or temperature sensor:** power `–` with the pill "not measurable"; temperature shows the CPU package value with the pill "= CPU package".
- **Fans:** if no fan sensor exists, the group stays visible as a one-line hatched tile "Fans · no sensor" with the detected reason (e.g. "the sensor bus is disabled by a boot parameter").
- **Tablet:** all panels full width, order: header strip, RAM budget, CPU history, threads, RAM history, GPU panels, sensors, thread history, temperature. **Phone:** the header strip becomes a 2×3 tile grid, thread history is dropped (note "available on a larger screen"), sensors as collapsible groups.
- **Interaction:** a click on a thread cell highlights the thread in both charts. A click on an owner bracket → VMs or Docker (filtered). Hovering a consumer in the RAM budget highlights it in bar, legend and history at once.

### 7.3 VMs (read-only)

```
┌ KEY FIGURES 16×2: running 3 / 7 │ vCPUs committed 20 on 18 threads │ RAM committed 80 / 125 GB │ passthrough 1 GPU ┐
┌ VM A 6×7 (live) ──────────────┐ ┌ VM B 5×7 ──────────────────┐ ┌ VM C 5×7 ───────────────────┐
│ [✓ running] <OS> · <IP>       │ │ as on the left, without    │ │ extra line when a proxy     │
│ ring CPU · ring RAM (fixed)   │ │ passthrough                │ │ host points at the VM:      │
│ thread strip, own threads     │ │                            │ │ "target of app.example.com" │
│ highlighted                   │ │                            │ │                             │
│ disk I/O ↕ · net ↕ sparklines │ │                            │ │                             │
│ disks: n with location        │ │                            │ │                             │
│ passthrough: GPU + audio      │ │                            │ │                             │
│ uptime 9 h 31 min             │ │                            │ │                             │
└───────────────────────────────┘ └────────────────────────────┘ └─────────────────────────────┘
┌ POWERED OFF 10×5 ───────────────────────────────────┐ ┌ WHAT IF 6×5 ─────────────────────────┐
│ table: name · vCPU · RAM · disks · note             │ │ RAM budget bar with the VM drawn in  │
│ VM D  6  76 GB  [⚠ does not fit next to VM A]       │ │ dashed while hovering a table row.   │
│ VM E  6  16 GB  [✓ fits: 12.6 GB reserve remains]   │ │ Result as a sentence                 │
└─────────────────────────────────────────────────────┘ └──────────────────────────────────────┘
```

- No start/stop. In the page header on the right the note "Display only. Control VMs in the Unraid WebGUI" with an external link.
- The "note" is computed: available RAM minus the VM's RAM against the warning threshold. CPU pins overlapping with running VMs produce "⚠ pins overlap with VM <name> (threads 2–7)".
- **`lg`/`md`:** VM cards 4 columns each. **Tablet:** cards stacked, "What if" below the table. **Phone:** compact cards (rings become bars), table as a card list (name, RAM large; vCPU, note small).

### 7.4 Network

```
┌ KEY FIGURES 16×2: ↓ 48.2 Mbit/s │ ↑ 6.4 Mbit/s │ link 2.5 GbE · 1.9% │ connections 312 │ Internet latency 14 ms │ loss 0.0% ┐
┌ THROUGHPUT 10×5 (live, mirrored) ────────────────┐ ┌ LATENCY AND LOSS 6×5 (live) ────────────────┐
│ interface selector in the header (default: the   │ │ 3 lines: gateway · DNS · Internet           │
│ main bridge)                                     │ │ loss as red bars at the bottom              │
└──────────────────────────────────────────────────┘ └─────────────────────────────────────────────┘
┌ INTERFACES 16×6 ─────────────────────────────────────────────────────────────────────────────────┐
│ groups: physical (NIC → bond → bridge as a chain) · Docker (docker0, br-…) · VMs (vnet0 → VM A)  │
│ · containers (veth… → container, collapsed "24 veth")                                            │
│ columns: name · belongs to · state · link · ↓ · ↑ · utilisation (bar relative to link speed)     │
│          · errors · drops · sparkline                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ ACTIVE CONNECTIONS 16×9 (live, flush) ───────────────────────────────────────────────────────────┐
│ [⌕ Search] [direction: in|out|local] [protocol] [state] [service ▾] [external only]  312 of 312  │
│ direction · proto · source · destination · port · state · service/container · duration · volume ▨│
│ ← in      TCP    203.0.113.207:51822 → :32400   ESTABLISHED  media-server      12 min   ▨▨▨       │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Volume column:** when per-connection accounting is unavailable, the column stays visible as a narrow hatched column. Header tooltip: "Data volume per connection cannot be recorded. Connection-tracking accounting is switched off on the server; the Command Center does not change server settings." The same sentence in the panel footer.
- **Direction:** arrow icon plus word. `←` in (cyan), `→` out (violet), `↔` local (`text-3`).
- **Interfaces without a link speed** (bridges, veth): no utilisation bar; the cell shows `–` with the tooltip "virtual, no link speed".
- Connections are updated every interval without changing the scroll position. New rows glow for 600 ms in `accent-bg`. If the list is paused or scrolled, a chip "Show 18 new" appears at the top.
- **Tablet:** charts stacked, interfaces without sparkline and drops, connections without duration. **Phone:** key figures as a 2×3 grid, interfaces with only the group "physical" open, connections as a card list (service and peer large; direction, port, state small).

### 7.5 Traffic

Page header: interface selector, time range **1 h / 6 h / 24 h / 7 d / 30 d**.

```
┌ KEY FIGURES 16×2: total ↓ 184 GB │ total ↑ 21.4 GB │ peak ↓ 412 Mbit/s (Tue 21:14) │ peak ↑ │ Ø ↓ │ Ø ↑ ┐
┌ HISTORY 16×7 (live at 1 h) ──────────────────────────────────────────────────────────────────────┐
│ mirrored areas download/upload, drag = zoom, overview strip from 24 h                            │
│ a selection in the chart filters the key figures and both panels below                           │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ TOP CONSUMERS 6×8 ──────────────────────┐ ┌ SHARES OVER TIME 10×8 ───────────────────────────────┐
│ tabs: containers · VMs · interfaces     │ │ stacked areas of the top 7 + "Others",               │
│ top list with a split bar ↓/↑,          │ │ switch download / upload                             │
│ volume and share in %                   │ │                                                      │
└─────────────────────────────────────────┘ └──────────────────────────────────────────────────────┘
┌ PER INTERFACE 16×4: small charts side by side (bridge, NIC, docker0, vnet*), same Y scale ───────┐
```

- Panel footer for "containers", when host-network containers exist: "Containers on the host network cannot be separated from the host. Their traffic is listed under 'Host'." The row "Host (incl. <names>)" carries an `info` mark.
- If retention does not cover the selected range, the curve ends and the missing part is hatched: "Data available only since 12 Dec".
- **Resolution:** 1 h = 2 s values, 24 h = 1 min, 7 d = 10 min, 30 d = 1 h.
- **Tablet/phone:** top consumers before "Shares over time"; "Per interface" scrolls horizontally.

### 7.6 Geo Map

Reference: `mockup/geo.html`. Page header: direction switch "Inbound | Outbound | Both" (§7.6.1), chips for the kinds (HTTP, Direct, Approximate, Outbound), time range **Live / 1 h / 24 h / 7 d / 30 d**, button "Pause".

```
┌ MAP 12×10 (live, flush) ────────────────────────────────────────────────┐ ┌ ORIGIN 4×5 ────────┐
│ [Latest 16:19:38 ● Amsterdam, NL → app.example.com]                     │ │ ▨ hidden 1,284     │
│        ┌▨▨ ORIGIN HIDDEN · TUNNEL ▨▨─────┐                              │ │   89.6%            │
│        │ 1,284 requests via <tunnel IP>  │┄┄┄┄◎ server                  │ │ ● HTTP 96 ◆ dir. 41│
│        └─────────────────────────────────┘   ╱ ╲                        │ │ ○ approx. 12 ▢ LAN │
│   ∙∙∙∙∙∙∙∙  dot-grid world map  ∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙∙      │ ├ TOP COUNTRIES 4×5 ─┤
│ ┌ legend: kind of access ───┐                                    [+][−] │ │ DE ▬▬▬▬▬▬▬ 71      │
│ └───────────────────────────┘ IP Geolocation by DB-IP · as of <month>   │ ├ TOP IPS 4×6 ───────┤
└─────────────────────────────────────────────────────────────────────────┘ │ ▨ <tunnel IP> 1,284│
┌ TIMELINE 12×3: bars per time slice, stacked by kind, draggable selection window ───────────────┐ └────────────────────┘
┌ ACCESSES 12×6 (table): latest · kind · source · location · accuracy · target · service · status · count ┐
```

**The four inbound kinds differ in shape, line and colour** (never by colour alone). The fifth kind, (e) outbound connections, is in §7.6.1:

| Kind | Marker | Line to the server | Light point | Colour | Counted as |
|---|---|---|---|---|---|
| (a) HTTP through the reverse proxy | filled circle, radius `2.2 + 0.75·√count` px, halo 16 % | solid 1.2 px | yes | `series-1` | "access" |
| (b) direct network connection | filled diamond, same size rule | dashed `5 4` | yes | `series-2` | "connection" |
| (c) approximate location (only the country known, or accuracy > 200 km) | hollow ring at the country centre + dashed uncertainty circle (radius = accuracy, at least 46 px at world view) | dotted `1 5` | **no** | `--cc-map-approx` | by source, with the prefix "≈" |
| (d) origin hidden (tunnel / proxy in front) | **no marker on the map** | hatched band from the server to the tile | no | hatching | its own counter |

- **Tunnel (d):** applies when requests reach the reverse proxy from a tunnel or NAT address, so the real client address is not in the logs. A hatched tile sits as an overlay next to the server, over open sea where possible, and is connected to the server by a short hatched band (7 px wide, dash `1.5 4`, `text-3`, 55 %). Content: "ORIGIN HIDDEN · TUNNEL", the number large, the sentence "arrive via `<tunnel address>`. The real source is not in the proxy logs and is not estimated." The tile moves with the server when zooming and always stays visible. The same counter is at the top of the "Origin" panel, as the first row of "Top IPs" and as a hatched share of the timeline bars. Hidden accesses are **never** placed on the tunnel exit, the server location or a country. Without such traffic the tile is not shown.
- **Private IPs** (RFC 1918, CGNAT 100.64/10, link-local, ULA) are never resolved. They appear only as the counter "LAN, never located".
- **Server:** a white ring 6 px with crosshair strokes and a pulsing halo, label "<server name> · <country>". The location is a setting (country or coordinates), not a lookup. Tooltip: "Location from the settings".
- **Map (ECharts `geo`, local world GeoJSON):** land areas `--cc-map-land`, borders 0.5 px `--cc-map-border`, sea transparent, `aspectScale: 0.75`, Antarctica hidden (`boundingCoords` from 84° N to 58° S). On top a **dot grid** of the land areas (spacing 1.9°, dot 3.2 px at 1400 px map width, `--cc-map-dot`), computed once at build time from the GeoJSON and drawn as a `scatter` series. From zoom level 2.5 the dot grid fades out (opacity 1 → 0 between zoom 2 and 3) and the country areas become more distinct (`--cc-map-land-hover`) so that cities can be told apart. Graticule every 30° / 20° in `line-1`. (The mockup shows only the dot grid because no GeoJSON is embedded.)
- **Lines:** `lines` series, arc with `curveness: 0.24`, opacity 0.6. Light point: `effect` with `symbolSize: 4`, `trailLength: 0.25`, duration 2.2–5 s by distance. In live mode one light point is created per new access and runs once; in the other ranges the points of the 12 most frequent sources loop. At most 40 lines at once (the most frequent); the rest only as markers.
- **Zoom/pan:** mouse wheel and drag, buttons `+` `−` and "Centre on server". Zoom 1–12. Labels (city, count) only for the 8 largest markers, from zoom 3 for all visible ones.
- **Clustering:** markers less than 14 px apart are merged into one marker with the sum; a click zooms in.
- **Marker tooltip:** place, country, kind (icon + word), count, top 3 targets, latest, accuracy ("city" or "country only · centre"). A click filters table and lists to this place.
- **Top countries:** split bar by kind. **Top IPs:** kind marker, IP in mono, place and most frequent target below, count. A click opens a drawer with all accesses of this IP.
- **Attribution (mandatory, CC BY 4.0):** "IP Geolocation by DB-IP" as a link to `https://db-ip.com` at the bottom left of the map, always visible, 11 px `text-3`, with the database date. Plus "City locations are approximations". Also in Settings › Geo-IP.
- **Without a geo database:** the map shows only the server and the tunnel tile, above it a hatched block "No Geo-IP database loaded" with a button to the settings. Table and counters keep working (location column: `–`).
- **`lg`/`md`:** map full width, the three side panels below it side by side. **Tablet:** likewise, legend collapsed to a button. **Phone:** map 4:3, overlays reduced to the tunnel counter (as a row below the map) and the attribution; order: origin, map, top countries, top IPs, timeline, table as a card list.

#### 7.6.1 Fifth kind: (e) outbound connections

TCP connections that the server, a container or a VM bridge **opens to the Internet** (public peer, local port not listening). Source: `/proc/net/tcp` per network namespace, every 5 s. Known: peer, port, container (through the namespace) and first/last sighting. **Not** known: volume, exact duration and the operator of the peer.

**1. Marker, line, colour**

| Kind | Marker | Line | Light point | Colour | Counted as |
|---|---|---|---|---|---|
| (e) outbound connection | filled triangle pointing up, edge length `5 + 1.5·√count` px, halo 16 % | dash-dot `8 3 1 3`, 1.2 px, opacity 0.55, **starts at the server** | yes, runs **away from the server** to the destination | `--cc-map-outbound` (dark `#F472B6`, light `#D23F8C`) | "destination" / "outbound connection", never "access" |

- The colour is `series-5`, which thereby has the fixed meaning "outbound (map)" (§2.4). It collides with none of the four kinds, not with `series-1` to `series-4` and not with a status colour (pink instead of red; the marker is also a triangle and never a square).
- Direction is encoded three times: shape (triangle), line style (dash-dot), travel direction of the light point. In addition the line ends at the destination in a 5 px arrowhead (`symbol: ['none', 'arrow']`); inbound lines have none.
- Arcs of outbound lines curve the opposite way (`curveness: -0.24`). If an inbound marker lies at the same place, the two lines form a lens and do not overlap.
- If an outbound destination falls on the same place as an inbound marker, they are not clustered: the triangle sits 8 px to the right. Clustering happens only within the same direction.
- Approximate destinations (only the country known) follow kind (c): a hollow ring at the country centre, but with a hollow triangle in the ring and a dash-dot line in `--cc-map-outbound` at 40 % opacity, without a light point.

**2. Chip and direction switch**

- In the page header, before the kind chips, there is a segmented control **"Inbound | Outbound | Both"** (URL `?dir=in|out|both`, keys `I` / `O` / `B`). Then the chips: HTTP, Direct, Approximate, **Outbound** (with a triangle mark). The "Outbound" chip is operable only with "Both"; with "Inbound" it is off; with "Outbound" the chips HTTP and Direct are greyed out.
- **Default: "Inbound", outbound connections off.** Reasons: (1) the page first answers "who is accessing my server?", which is the security-relevant question. (2) Outbound is many times more frequent (CDNs, update servers, relays) and would cover the few located inbound accesses. (3) Outbound destinations are mostly data centres whose locations say little. The choice is stored per user.
- Even with "Inbound" the legend shows the row "▲ Outbound connections · 214 destinations" in `text-3` as a hint that the data exists. A click switches to "Both".

**3. Tooltip on the destination marker**

```
▲ Outbound connection
Frankfurt am Main, Germany · city (approximate)
198.51.100.132                             3 connections
────────────────────────────────────────────────────────
From        media-server → "Host" (host network)
Ports       443/tcp
First seen  16:02:10          Last seen  16:19:35 (active)
Operator    ▨ not known
```

- "Operator" stays visible as a row and is hatched. Tooltip text: "The geo database (DB-IP City Lite) contains no operator and no ASN." No name is guessed, not even from well-known address ranges.
- "From" names the container. For host-network containers it says "Host" with the addition "(host network, container not separable)". Several containers: the three most frequent, then "+ 2 more".
- Times are called "First seen" and "Last seen", never "duration". Tooltip footer in `text-3`: "Sampled every 5 s. Shorter connections may be missing. Volume cannot be recorded."
- **VPN containers:** if the connection comes from a container marked as a VPN client (list in Settings), the marker carries a small lock and the tooltip the row "The destination is the VPN endpoint. Where the traffic goes after that is not visible." Lists show the hatched pill "VPN endpoint" for it. The location is shown but not described as the destination of the traffic.

**4. Side panels by direction**

The switch in the page header applies to the map, the timeline, all side panels and the table. Inbound and outbound are **never added up into one total**.

| Panel | Inbound | Outbound | Both |
|---|---|---|---|
| Head tile (previously "Origin") | title "Origin", content as before | title "Destinations": tiles "Destinations located", "Approximate", "VPN endpoint ▨", "LAN (not mapped)", plus "Containers with connections 9 / 24" | two rows: "← Inbound 1,433" and "→ Outbound 214 destinations", each with a split bar by kind; the tunnel counter stays at the top |
| Top countries | as before | same list, bars in `--cc-map-outbound` | **two** bars per country, one above the other (top inbound split by kind, bottom outbound), two number columns "← · →"; sorted by the column whose header was clicked |
| Top IPs | as before | title "Top destinations": triangle, IP, place, below it container and ports, on the right the number of sightings | two tabs in the panel header "Sources · Destinations" |
| Timeline | as before | bars = number of simultaneously open outbound connections per slice (maximum), in `--cc-map-outbound` | mirrored: inbound upwards, outbound downwards, zero line `line-3` |
| Table | columns as before | latest · container · destination IP · location · accuracy · ports · first seen · sightings · state (active / ended) · volume ▨ | additional first column "direction" (arrow + word, as in Network); columns "source/destination" and "service/container" merged |

The units differ and are therefore always stated: inbound "requests" or "connections", outbound "destinations" (distinct peers) and "sightings" (samples with the connection open).

**5. Panel "Destinations by container"**

Side panel 4×6 below "Top IPs", visible with "Outbound" and "Both" (with "Inbound" collapsed to the panel header with a counter). On `lg`/`md` as the fourth panel of the row below the map.

```
┌ DESTINATIONS BY CONTAINER ● ── by destinations ▾ ┐
│ ▸ media-server → Host        ▬▬▬▬▬▬▬▬  38 · 6 countries │
│ ▾ vpn-downloader 🔒          ▬         1 · NL           │
│     ▲ 203.0.113.7  Amsterdam, NL  1194   [▨ VPN endpoint] │
│ ▸ indexer                    ▬▬▬       12 · 3 countries │
│ ▸ Host (Unraid)              ▬▬         9 · 2 countries │
│ ▸ VM bridge                  ▬▬         7 · 4 countries │
└ 9 of 24 containers have outbound connections ───────────┘
```

- Row: name (with status dot), bar relative to the largest value, number of destinations, number of countries. Sorting switchable: destinations, active connections, name. At most 8 rows, then "Others (n)".
- Expanding shows the container's 5 most frequent destinations (triangle, IP, place, ports), below them "All 38 in the table".
- **Hover** on a row highlights this container's lines and markers on the map; all others drop to 20 % opacity. A **click** filters map, lists and table to the container (chip "Container: <name> ✕" in the page header).
- Fixed rows: "Host (Unraid)" combines the host namespace and carries the tooltip "includes containers on the host network". "VM bridge" combines connections that are visible only through the bridge; if nothing is visible for VMs, the hatched row "VMs: connections from inside a VM are not visible from the host" stands there.
- Panel footer: "Attribution by network namespace. Volume cannot be recorded."

**6. Live behaviour and limits**

- **One new connection = one light point.** "New" means: the triple container + destination IP + port was not present in the previous sample. The point runs once from the server to the destination; at the destination the triangle pulses once. After that the line stays still.
- **Long-lived connections are not animated again.** As long as a connection exists, its line is static (opacity 0.55). When it disappears, the line fades out after 30 s (opacity → 0 in 600 ms); the marker stays for the selected range, then at 60 % opacity and without a line. If the same triple reappears within 60 s, it does not count as new (no light point for services that briefly reconnect).
- **Ranges 1 h to 30 d:** no looping animation for outbound lines. Looping light points are reserved for inbound accesses.
- **Throttling:** at most 6 new outbound light points per 5 s sample. If more arrive, the 6 with the rarest destinations run and the rest appear without animation; the ticker says "+ 14 more outbound connections".
- **Limits:** at most 25 outbound lines and 150 outbound markers at once (within the overall limits of 40 lines / 300 markers from §11; with "Both" the directions share the 40 lines as 20 + 20). Selection: active connections before ended ones, then by sightings. Whatever is not drawn is stated in the legend as "64 more destinations in the table only".
- **Clustering:** destinations within 14 px are merged into one triangle with a number; many addresses of the same data centre thus yield one marker. The tooltip then lists the 5 most frequent IPs.
- **Ticker "Latest":** with "Outbound"/"Both" it also shows outbound events, with a triangle and an arrow: "▲ indexer → Frankfurt, DE :443".
- **Reduced motion:** no light points; new destinations appear without a pulse; the ticker carries the information.
- **Overview widgets:** `geo.summary` gets a set-off row below the four kinds, "▲ Outbound · 214 destinations · 9 containers" (without a bar because the unit differs). `geo.mini` shows outbound only when enabled in the widget settings (default off).

### 7.7 Docker

Page header: search field, chips "All 29 · Running 24 · Stopped 4 · Error 1", sorting (name, CPU, RAM, network, uptime), switch cards / table.

```
┌ KEY FIGURES 16×2: running 24 / 29 │ CPU of all containers 28% │ RAM 17.4 GB │ net ↓↑ │ docker image 26 / 250 GB ┐
┌ card ──────┐ ┌ card ──────┐ ┌ card ──────┐ ┌ card ──────┐     cards 4×4 (4 per row on xl,
│ §6.11      │ │            │ │            │ │            │     3 on lg, 6 on 2xl)
└────────────┘ └────────────┘ └────────────┘ └────────────┘     order: errors, running, stopped
```

- **Table view:** status · name · image · CPU (bar + value) · RAM (bar relative to the limit) · net ↓ ↑ · uptime · restarts · ports · IP · health · actions.
- **Details drawer** (click on a card or row), tabs: **Overview** (CPU, RAM, network history, ports with link, IP, network, image with tag and creation time, limits, CPU pins as a thread strip, mounts) · **Logs** (live stream as in the Log Center, search, follow on/off, line wrap on/off, download) · **Events** (start, stop, die, oom, health) · **Connections** (the filtered connection table).
- **Actions:** start (no confirmation), **stop and restart with a confirmation dialog** (§10.4). Running action: the card shows "stopping …" with a spinning icon. Result as a toast. The socket proxy's error message appears in the toast in plain text. No delete, no update, no edit.
- **Self-protection:** the Command Center's own containers and the socket proxy have no stop action (button disabled, tooltip "Would end this interface").
- **Host-network containers:** network `–` plus the hatched pill "Network not separable (host network)".
- **Tablet:** 2 cards per row. **Phone:** compact rows (status dot, name, CPU, RAM); tapping opens the sheet; actions only in the sheet.

### 7.8 Storage

```
┌ KEY FIGURES 16×2: array started │ used 12.8 / 21.5 TB │ hottest disk 49 °C (<name>) │ SMART 5 ok · 1 notice ┐
┌ PARITY CHECK 16×2 (only when active, info) ──────────────────────────────────────────────────────┐
│ ⓘ Parity check running · check only ▬▬▬▬▬▬▬▬▬▬▬▬▬▭▭▭▭▭▭ 62.4% · 148 MB/s · ≈ 14 h left · 0 errors│
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ ARRAY 7×5 ─────────────────────┐ ┌ POOL <name> · ZFS MIRROR 6×5 ───┐ ┌ OTHER POOLS · FLASH 3×5┐
│ bracket "Array · 1 parity"     │ │ bracket "Mirror · ONLINE"       │ │ disk cards stacked     │
│ disk cards parity, data disks  │ │ member cards side by side       │ │ single-disk pool:      │
│ (§6.10)                        │ │ pool fill 56% · next scrub      │ │ "no redundancy"        │
└────────────────────────────────┘ └─────────────────────────────────┘ └────────────────────────┘
┌ READ AND WRITE 10×5 (live) ────────────────────────┐ ┌ TEMPERATURES 6×5 ─────────────────────┐
│ one line per device, switch read/write             │ │ one line per disk, thresholds by type │
└────────────────────────────────────────────────────┘ └───────────────────────────────────────┘
┌ SHARES 16×7 ─────────────────────────────────────────────────────────────────────────────────────┐
│ table: share · located on (chips: pools, disks) · mover rule · used · bar (relative to the       │
│ largest share) · free · SMB. Sorted by size. Above it a split bar "What fills <disk>?" with the  │
│ 8 largest shares.                                                                                │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- The layout follows the pools found: one panel for the array, one per pool. Column widths above are the example for one array, one mirror and one single-disk pool; with more pools the pool panels wrap into further rows of the same height.
- **Fill thresholds:** ticks at 80 % (warning) and 90 % (critical); the bar colour changes from the threshold.
- **Parity check:** the banner appears only during a run; otherwise the key figures say "Last check <date> · 0 errors · next <date>". With errors > 0 the banner becomes `warn`.
- **Disk drawer:** tabs Overview (temperature and I/O history) · SMART (attribute table) · Identity (model, serial number, firmware, power-on hours). Footer note: "SMART values come from Unraid's last poll (16:05). Disks are not woken for this."
- **Known notices** (e.g. NVMe wear) appear as a `warn` pill on the card and as an alert.
- **Docker image file:** its own row below "Shares" with the footnote "Usage is polled rarely, as of 15:00".
- **Tablet:** array and pools stacked. **Phone:** disk rows instead of cards (two lines: name + temperature, below them bar + I/O), shares as a card list (name, used large).

### 7.9 Logs (Log Center)

```
┌ CATEGORIES 3×n ──┐ ┌ ⌕ Full text … [DEBUG][INFO][WARNING][ERROR][CRITICAL] [time ▾] [source ▾] ● Live │ Group │ ⤓ ┐
│ All         4,812│ ├ TIMELINE 13×2: bars per time slice, stacked by severity, drag = time filter ───────────────┤
│ Errors & warn. 37│ ├──────────────────────────────────────────────────────────────────────────────────────────────┤
│ ──────────────── │ │ 16:19:41 DEBUG    emhttpd       spinning check: sdb active                                 │
│ System       912 │ │ 16:18:07 ⓘ INFO   docker        container app health_status: healthy                       │
│ Kernel       148 │ │▌16:11:52 ⚠ WARN   proxy         GET /wp-login.php 404 · client <tunnel IP> (tunnel)   ×14  │
│ Docker     1,204 │ │▌14:02:11 ⊗ ERROR  docker        container downloader died (exitCode=1)                     │
│ Network      310 │ │ …  virtualised stream, newest at the top                                                   │
│ Authentication 12│ └──────────────────────────────────────────────────────────────────────────────────────────────┘
│ SSH            9 │   click on a row → detail drawer on the right (§6.12)
│ Firewall     ▨   │
│ Application 1,870│
│ Unraid       204 │
│ Hardware      23 │
└──────────────────┘
```

- **Categories:** left rail 200 px, items 32 px with a counter (mono, right). "Errors & warnings" is at the top as a quick filter. Counter in `warn`/`crit` when the category contains such entries in the range.
- **Categories without a source** (typically Firewall, because Unraid logs no packet-filter events): they stay in the rail; the counter is a hatch mark. Selecting one shows the hatched block (text §12.2) in the stream.
- **Live:** switch in the header. On: new rows appear at the top while the stream is at the very top. As soon as the user scrolls, the view freezes and shows a chip "24 new entries ↑". Above 20 rows per second, updates come in blocks every 500 ms.
- **Search:** full text with highlighting, syntax `source:sshd`, `level:>=warning`, `"exact phrase"`, `-exclusion`. Filters are shown as chips below the search field and are in the URL.
- **Group:** switch, default on.
- **Export:** menu "Visible selection as CSV / JSON / text", stating the row count; from 50,000 rows a confirmation.
- **Highlighting:** ERROR and CRITICAL as in §6.12. In live mode CRITICAL rows stay pinned at the top for 10 s while scrolling.
- **Tablet:** categories become a horizontally scrolling chip row. **Phone:** two-line row (time + level + source / message, truncated to two lines), filters in a sheet, timeline histogram 40 px high.

### 7.10 Security

No numeric score. A number such as "82/100" would pretend a precision the data does not have. Instead a **state in three levels with reasons**: "Nothing unusual" (ok), "Watch" (warn), "Act" (crit).

```
┌ SITUATION 5×6 ─────────────────────┐ ┌ FAILED LOGINS 7×6 ───────────────────────┐ ┌ CONSPICUOUS IPS 4×6 ─┐
│ [⚠ Watch]        state 24 px       │ │ bars per hour, stacked:                  │ │ IP · place or ▨ ·    │
│ reasons as a checklist:            │ │ SSH · WebGUI · proxy 401/403             │ │ reason pill (scanner,│
│ ✓ No new listening ports           │ │ figures: 24 h · 7 d · latest             │ │ failed logins) ·     │
│ ⚠ 3 failed SSH logins from the LAN │ │                                          │ │ count · latest       │
│ ⚠ Database port open on the LAN    │ │                                          │ │                      │
│ ▨ Firewall: not monitored          │ │                                          │ │                      │
└────────────────────────────────────┘ └──────────────────────────────────────────┘ └──────────────────────┘
┌ SCANNER REQUESTS 5×6 ──────────────┐ ┌ SSH ACCESS 6×6 ──────────────────────────┐ ┌ LISTENING PORTS 5×6 ─┐
│ top paths: /wp-login.php ×14,      │ │ time · result (✓/✗) · user · source ·    │ │ port · proto ·       │
│ /.env ×9, /.git/config ×4          │ │ method (key/password)                    │ │ service · reachable  │
│ with status distribution           │ │                                          │ │ (LAN/all) · [NEW]    │
└────────────────────────────────────┘ └──────────────────────────────────────────┘ └──────────────────────┘
┌ SUSPICIOUS EVENTS 12×5: timeline (event stream) ──────────────────────────────────┐ ┌ FIREWALL 4×5 ▨ ─────┐
└───────────────────────────────────────────────────────────────────────────────────┘ └──────────────────────┘
```

- **Situation:** the level is the highest level of the check items. Each item is clickable and leads to its source. Unmonitored areas appear as a hatched row in the list and do not lower the level.
- **New ports:** a port that listens for the first time in the last 24 h gets the tag "NEW" (`info`) and a check item in the situation. Button "Mark as known".
- **Conspicuous IPs behind a tunnel:** the place cell shows the hatched pill "Origin hidden". The tunnel address is never presented as an "attacker"; the row is called "via tunnel (source unknown)".
- **No automatic blocking.** Footnote in the panel "Conspicuous IPs": "Observation only. The Command Center blocks nothing." There is no block button.
- **Tablet:** 2 panels per row, situation full width at the top. **Phone:** situation, events, failed logins, then the lists as collapsible panels.

### 7.11 Alerts

Tabs in the page header: **Active (3) · History · Rules · Channels**.

```
ACTIVE                                                        RULES
┌ [Critical 0][Warning 3][Notice 1]  [unacknowledged only]┐   ┌ table: on/off · name · condition · level · channels · last triggered ──┐
│ ┌▌alert card (§6.14) ──────────────────────────────┐   │    │ ◉ RAM critical     RAM > 92% for 2 min      Critical  ntfy   02:09    │
│ └──────────────────────────────────────────────────┘   │    │ ◉ Container crashed   exit ≠ 0              Warning   ntfy   14:02    │
│ ┌▌alert card ──────────────────────────────────────┐   │    └ [+ Rule] ─────────────────────────────────────────────────────────────┘
│ └──────────────────────────────────────────────────┘   │    click → rule editor in the drawer
└─ 10 columns, sorted: level, then start ────────────────┘
┌ right 6 columns: 7 d HISTORY (bars per day by level) · MOST FREQUENT RULES (top list) ┐
```

- **Levels:** Critical, Warning, Notice (information). States: active, acknowledged, muted (until a time), resolved.
- **Actions:** Acknowledge (stays in "Active", dimmed, until resolved), Mute 1 h / 8 h / until resolved, Archive (resolved only). Multi-selection with a bulk action.
- **History:** table start · end · duration · level · rule · trigger value · acknowledged by · channels. Filters by level, rule, range.
- **Rule editor (drawer 640 px):** a form as a readable sentence to fill in:
  "**When** [metric ▾] [of: container/disk/service ▾] [> ▾] [90] [%] **for longer than** [5 min ▾], **then** [Warning ▾] **to** [☑ ntfy ☐ Discord ☐ Telegram ☐ e-mail]. **Repeat** [never ▾]. **Send all-clear** [☑]."
  Below it a **preview:** a chart of the metric over 24 h with the threshold as a dashed line and marked sections in which the rule would have triggered, plus the sentence "Would have triggered twice in the last 24 h." Buttons: Save, Send test message, Delete (with confirmation).
- **Metrics:** CPU utilisation, RAM utilisation, RAM available, temperature (per sensor), disk space (per disk, pool, share), NVMe wear, SMART errors, container crashed, container unhealthy, container restarts, VM ended, service unreachable, response time, proxy target dead, unusual traffic (multiple of the 7-day mean), failed logins per period, new listening port, parity errors, packet loss, latency, data source failed. Metrics without a source are visible in the selection, disabled, and carry the reason.
- **Channels:** cards for ntfy, Discord webhook, Telegram, e-mail. Each: status pill (configured / not configured / last send failed), form, "Send test". **ntfy:** if Unraid's own ntfy agent is configured, the card shows "Uses Unraid's ntfy setting". The topic is never displayed, not even masked; instead "Topic: taken from Unraid (not viewable)". Secrets (webhook URL, token, password) are shown after saving only as "saved · replace".
- **Tablet/phone:** the right column is dropped or moves below the list; alert cards full width; rule editor as a full-screen sheet.

### 7.12 Services

```
┌ AVAILABILITY 10×8 ───────────────────────────────────────────┐ ┌ REVERSE PROXY HOSTS 6×8 ─────────────────┐
│ range 24 h / 7 d / 30 d                                      │ │ domain → target · status · response time │
│ ● password manager ▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮▮  100%    38 ms  │ │ dead targets first, with a reason pill:  │
│ ● media server     ▮▮▮▮▮▮▮▮▮▮▮▯▮▮▮▮▮▮▮▮▮▮▮▮▮  97.9%   52 ms  │ │ ■ share.example.com → :8666              │
│ groups: container services · proxy hosts · infrastructure    │ │   [Target does not exist]                │
│ (gateway, DNS, Internet)                                     │ │ ■ office.example.com → :8282             │
└──────────────────────────────────────────────────────────────┘ │   [Container stopped]                    │
                                                                 └──────────────────────────────────────────┘
┌ DNS · ADGUARD 8×7 ────────────────────────────┐ ┌ BACKUP 4×7 ─────────────┐ ┌ SCHEDULED TASKS 4×7 ──────┐
│ switch between instances (if several)         │ │ last run Sun 13 Dec     │ │ timeline of the next 24 h │
│ queries 48,213 · blocked 6,104 (12.7%)        │ │ [✓ successful] 41 min   │ │ with markers:             │
│ history: queries vs. blocked                  │ │ next: Sun 20 Dec 04:00  │ │ 03:40 Mover               │
│ top domains · top blocked · top clients       │ │ target ▨ not checkable  │ │ list: parity check, ZFS   │
│ footer: "Statistics since the Command Center  │ │ (remote share may be    │ │ scrub, backup, update     │
│ started"                                      │ │ offline) · not backed   │ │ checks                    │
│                                               │ │ up: …                   │ │                           │
└───────────────────────────────────────────────┘ └─────────────────────────┘ └───────────────────────────┘
┌ UNRAID NOTIFICATIONS 16×5: list unread / archive · level · time · subject · text ───────────────┐
```

- **Dead proxy targets** are distinguished by reason: "Target does not exist" (the port is not listening, no container), "Container stopped" (the port belongs to a known stopped container), "Other device unreachable". Each is `crit` in the list, but together they raise only **one** alert ("5 proxy targets unreachable").
- **DNS:** the query log can be very large and is only followed from the end of the file. The footer therefore says: "Statistics since <date time> (start of evaluation). Older queries are not read."
- **Panels follow what is installed.** The DNS panel appears only when an AdGuard Home instance is found, Backup only with a supported backup plugin; otherwise the row is filled by the remaining panels.
- **Backup target on a remote share:** the tile "Target folder" is hatched: "Not checked. The target is on a remote share that is only reachable while that machine is running."
- **Tablet:** availability and proxy hosts stacked, DNS full width, backup and tasks side by side. **Phone:** availability with 30 segments, DNS lists as tabs.

### 7.13 Settings

Two columns: on the left a sub-navigation 200 px (sticky), on the right forms, width at most 56 rem. Sections as panels with a title, one row per setting: left the name 14 px `text-1` and explanation 12 px `text-3`, right the control. Changes are collected; a sticky bar at the bottom shows "3 unsaved changes · Discard · Save".

| Sub-page | Content |
|---|---|
| Polling | intervals per group (live 1/2/3 s, disks 30 s, SMART 10 min, services 60 s, ping 5 s) with the estimated load |
| Retention | duration per resolution (raw values 24 h, 1 min 7 d, 10 min 30 d, 1 h 1 year), logs, accesses. Used storage shown as a bar |
| Thresholds | table metric · warning · critical, with a preview bar. Temperatures per sensor kind |
| Channels | as Alerts › Channels |
| Geo-IP | database date, size, automatic download on/off, button "Update now", server location (country or coordinates), licence notice "IP Geolocation by DB-IP" with link, CC BY 4.0 |
| Appearance | language (English / Deutsch), theme (dark / light / system), density (comfortable / compact), animations (full / reduced / system), reduce transparency, kiosk scale, tour. Each option with a mini preview |
| Account | user name, change password (current, new, repeat, strength indicator) |
| Sessions | table device · browser · IP · signed in since · last active · "this session". Actions "Sign out", "Sign out all others" |
| Data sources | see below |

**Data-source status** (table, grouped by area): source · status · delivers · last poll · duration · reason/note.

| Status | Pill | Example |
|---|---|---|
| Active | ok "active" | `/proc/stat` · every 2 s · 0.4 ms |
| Limited | warn "limited" | GPU engines: "physical function's view only" · traffic of a host-network container: "not separable" · backup target |
| Not present | na (hatched) | fans · integrated-GPU power · passed-through GPU · volume per connection · firewall log · each with its reason |
| Error | crit "error" | "Syslog not readable: EACCES" with the time and "Retry" |

The segment bar in the sidebar footer is the short form of this table. **Phone:** the sub-navigation becomes a list; a selection opens the sub-page with a back arrow.

### 7.14 Login and first-time setup

Full screen on `bg-0` with the measuring grid and one light field at the top centre. No status bar, no sidebar. A centred card, width 416 px, radius 14 px, `surface-1`, border `line-1`, `--cc-shadow-dialog`, padding 32 px.

```
            ▣  (mark 40 px)                                FIRST-TIME SETUP · step 1 of 2
        Unraid Command Center                              ▣  Unraid Command Center
        <server name> · <IP>                               Setup
                                                           ━━━━━━━━━━━━──────────── (progress, 2 segments)
        User name                                          Setup token
        [ admin                        ]                   [ ____-____-____-____          ]
        Password                                           The token is printed once in the container log:
        [ ••••••••••              (👁) ]                   ┌ docker logs <container> | grep -i setup ┐ [⧉]
                                                           └─────────────────────────────────────────┘
        [         Sign in         ]                        [       Continue       ]
        ☐ Stay signed in (30 days)
                                                           Step 2: user name · password · repeat
        v0.1.0 · connection ● ok                           strength bar, minimum length 12 · [Finish setup]
```

- Fields 40 px high (larger than in the rest of the app), label above the field 12 px `text-2`.
- **Errors:** field border `crit-line`, below it 12 px `crit-text` with an icon: "User name or password is incorrect." No hint as to which of the two. After 5 failed attempts: "Too many attempts. Please wait 60 s." with a countdown; the button is disabled meanwhile.
- **Setup token:** a mono field with automatic grouping; pasting allowed. Wrong token: "Token invalid or already used. A new one is printed in the log after the container restarts."
- **After completion:** the card shows a green tick, "Setup complete", and redirects to sign-in after 2 s.
- **Server unreachable:** the footer shows "connection ● lost" in `warn-text`; the button is disabled.
- Transition login → app: the card fades out (240 ms), the shell fades in, panels staggered (§9.2).
- **Phone:** card without border and shadow, full width with a 20 px margin, top-aligned with a 15 % offset.

---

## 8. Overview: widgets

### 8.1 Grid (`react-grid-layout`, `ResponsiveGridLayout`)

| Parameter | Value |
|---|---|
| `breakpoints` | `{ wall: 2560, xl: 1920, md: 1280, sm: 640, xs: 0 }` (relative to the window width) |
| `cols` | `{ wall: 24, xl: 16, md: 12, sm: 8, xs: 4 }` |
| `rowHeight` | 3.5 rem in px at runtime (56 px at a 16 px root, 63 px at 18 px, 94.5 px at 27 px; compact 3 rem) |
| `margin` | `[0.75 rem, 0.75 rem]` in px (12 px; compact 8 px) |
| `containerPadding` | `[0, 0]` |
| `compactType` | `'vertical'` |
| `draggableHandle` | `.widget-head` (active in edit mode only) |
| `resizeHandles` | `['se']` |
| `isDraggable`, `isResizable` | `true` in edit mode only |
| `useCSSTransforms` | `true` |

`rowHeight` and `margin` are recomputed when the root font size changes (ResizeObserver on `<html>`). Layouts are stored on the server per breakpoint and per profile ("Default", "Wall", custom).

### 8.2 Widget catalogue

Sizes in grid cells, relative to 16 columns. For other column counts the default layouts from §8.3 apply; minimum sizes are capped at the column count.

| ID | Title | Content | Min. W×H | Default W×H | Settings | Click target |
|---|---|---|---|---|---|---|
| `kpi.cpu` | CPU | utilisation, sparkline, temperature, power, load | 2×2 | 3×2 | – | Hardware |
| `kpi.ram` | Memory | used/total, bar with thresholds, available, "no swap" (if applicable) | 2×2 | 3×2 | – | Hardware › RAM |
| `kpi.net` | Network | ↓ ↑ live, sparkline, utilisation, errors, connections | 3×2 | 4×2 | interface | Network |
| `kpi.storage` | Storage | fill level of array and pools, parity pill | 2×2 | 3×2 | – | Storage |
| `kpi.workloads` | Containers · VMs | running/total, status matrix | 2×2 | 3×2 | – | Docker |
| `kpi.temps` | Temperatures | CPU, hottest disk, mainboard max. | 2×2 | 3×2 | sensors (up to 3) | Hardware › Sensors |
| `kpi.power` | CPU power | watts (RAPL), sparkline, energy today in kWh | 2×2 | 3×2 | – | Hardware |
| `kpi.clock` | Clock | large time, date, uptime | 2×2 | 3×2 | seconds on/off | – |
| `chart.load` | System load | total CPU + share of VMs, threshold | 4×4 | 9×6 | series (total / per owner), threshold, range | Hardware |
| `ram.budget` | RAM budget | key figures, budget bar, "Used now", legend, note | 5×5 | 7×6 | – | Hardware › RAM |
| `cpu.threads` | CPU threads | heatmap snapshot by owner | 4×4 | 5×4 | value: utilisation / clock | Hardware |
| `chart.net` | Throughput | mirrored curve ↓ ↑ | 4×3 | 6×4 | interface, range | Traffic |
| `net.latency` | Latency | 3 targets: value, sparkline, loss | 3×2 | 4×3 | targets | Network |
| `geo.summary` | External access | the four kinds with bars, tunnel sentence, top countries | 3×4 | 5×4 | range | Geo Map |
| `geo.mini` | Map | mini world map with markers and the tunnel counter, no zoom | 6×5 | 8×6 | range, light points on/off | Geo Map |
| `storage.disks` | Storage | disk rows, parity-check block | 4×4 | 5×5 | – | Storage |
| `docker.top` | Containers | top list + conspicuous ones (crashed, stopped) | 3×4 | 4×5 | sorting (CPU/RAM/net), count | Docker |
| `vms.list` | VMs | running VMs: status, CPU sparkline, RAM | 3×3 | 4×4 | – | VMs |
| `gpu.igpu` | GPU | utilisation, clock, engines; passed-through GPU as a hatched row | 3×3 | 4×4 | – | Hardware › GPU |
| `alerts.active` | Active alerts | compact cards, counter in the header, total in the footer | 3×3 | 3×5 | minimum level | Alerts |
| `events.stream` | Events | event stream of important events | 3×4 | 4×5 | minimum level (default WARNING + selected INFO), categories | Logs |
| `services.uptime` | Services | availability bars of selected services | 4×3 | 7×4 | services, range | Services |
| `dns.adguard` | DNS | queries, blocked %, sparkline, top 3 blocked | 3×3 | 4×4 | instance | Services |
| `security.state` | Security situation | state + the 3 most important check items | 3×3 | 4×4 | – | Security |
| `tasks.next` | Next tasks | mover, backup, scrub, parity with time until start | 3×2 | 4×3 | – | Services |

Widgets adapt their inner arrangement by **container query** to their own width, not to the window (example: the RAM budget legend has two columns from 34 rem content width, one below that; the KPI sparkline is dropped below 12 rem). If the height is insufficient, elements are dropped in a fixed order from the bottom; a widget never gets a scrollbar, except `events.stream`, `alerts.active` and `docker.top` (there the list scrolls, the header stays).

**RAM budget widget.** It shows, per consumer, the committed maximum and the current usage: VMs (fixed reservation unless ballooning is enabled), ZFS ARC (its configured maximum), containers with a memory limit individually, all other containers plus the host OS as one remainder. Below it the bar "Used now" over total RAM with reclaimable cache/buffers as a blue hatched segment and threshold ticks at 85 % and 92 %. If the host has no swap, the header carries the pill "No swap" and the footer the note from §12.3; with swap both are omitted.

### 8.3 Default layouts (profile "Default")

Notation `x, y, W, H`.

**`xl` · 16 columns (1920–2559 px)**, as in the mockup:

| Widget | x | y | W | H |
|---|---|---|---|---|
| `kpi.cpu` | 0 | 0 | 3 | 2 |
| `kpi.ram` | 3 | 0 | 3 | 2 |
| `kpi.net` | 6 | 0 | 4 | 2 |
| `kpi.storage` | 10 | 0 | 3 | 2 |
| `kpi.workloads` | 13 | 0 | 3 | 2 |
| `chart.load` | 0 | 2 | 9 | 6 |
| `ram.budget` | 9 | 2 | 7 | 6 |
| `cpu.threads` | 0 | 8 | 5 | 4 |
| `chart.net` | 5 | 8 | 6 | 4 |
| `geo.summary` | 11 | 8 | 5 | 4 |
| `storage.disks` | 0 | 12 | 5 | 5 |
| `docker.top` | 5 | 12 | 4 | 5 |
| `alerts.active` | 9 | 12 | 3 | 5 |
| `events.stream` | 12 | 12 | 4 | 5 |

**`wall` · 24 columns (≥ 2560 px)**, 17 rows, fits 2560 × 1440 and 3840 × 2160 without scrolling:

| Widget | x | y | W | H | | Widget | x | y | W | H |
|---|---|---|---|---|---|---|---|---|---|---|
| `kpi.cpu` | 0 | 0 | 4 | 2 | | `services.uptime` | 17 | 6 | 7 | 4 |
| `kpi.ram` | 4 | 0 | 4 | 2 | | `chart.net` | 0 | 8 | 8 | 4 |
| `kpi.net` | 8 | 0 | 5 | 2 | | `geo.summary` | 8 | 8 | 5 | 4 |
| `kpi.storage` | 13 | 0 | 4 | 2 | | `vms.list` | 13 | 8 | 4 | 4 |
| `kpi.workloads` | 17 | 0 | 4 | 2 | | `alerts.active` | 17 | 10 | 7 | 7 |
| `kpi.temps` | 21 | 0 | 3 | 2 | | `storage.disks` | 0 | 12 | 7 | 5 |
| `chart.load` | 0 | 2 | 9 | 6 | | `docker.top` | 7 | 12 | 5 | 5 |
| `ram.budget` | 9 | 2 | 8 | 6 | | `events.stream` | 12 | 12 | 5 | 5 |
| `cpu.threads` | 17 | 2 | 7 | 4 | | | | | | |

**`md` · 12 columns (1280–1919 px):**

| Widget | x | y | W | H | | Widget | x | y | W | H |
|---|---|---|---|---|---|---|---|---|---|---|
| `kpi.cpu` | 0 | 0 | 4 | 2 | | `cpu.threads` | 0 | 11 | 5 | 4 |
| `kpi.ram` | 4 | 0 | 4 | 2 | | `chart.net` | 5 | 11 | 7 | 4 |
| `kpi.net` | 8 | 0 | 4 | 2 | | `storage.disks` | 0 | 15 | 7 | 5 |
| `kpi.storage` | 0 | 2 | 6 | 2 | | `geo.summary` | 7 | 15 | 5 | 5 |
| `kpi.workloads` | 6 | 2 | 6 | 2 | | `docker.top` | 0 | 20 | 4 | 5 |
| `chart.load` | 0 | 4 | 6 | 7 | | `alerts.active` | 4 | 20 | 4 | 5 |
| `ram.budget` | 6 | 4 | 6 | 7 | | `events.stream` | 8 | 20 | 4 | 5 |

**`sm` · 8 columns (640–1279 px):** `kpi.cpu` 0,0,4,2 · `kpi.ram` 4,0,4,2 · `kpi.net` 0,2,4,2 · `kpi.storage` 4,2,4,2 · `kpi.workloads` 0,4,8,2 · `alerts.active` 0,6,4,5 · `docker.top` 4,6,4,5 · `ram.budget` 0,11,8,6 · `chart.load` 0,17,8,6 · `events.stream` 0,23,8,5 · `storage.disks` 0,28,8,5 · `cpu.threads` 0,33,8,4 · `chart.net` 0,37,8,4 · `geo.summary` 0,41,8,4.

**`xs` · 4 columns (< 640 px):** all widgets 4 wide; the height follows the content (a simple stack instead of a grid, no `react-grid-layout`). Order by urgency: `kpi.cpu`, `kpi.ram`, `alerts.active` (only when alerts are active), `kpi.net`, `kpi.workloads`, `kpi.storage`, `ram.budget`, `events.stream`, `chart.load`, `docker.top`, `storage.disks`, `chart.net`, `cpu.threads`, `geo.summary`. On a phone there is no dragging and resizing; edit mode offers a list with a handle for reordering and a switch for hiding.

**Profile "Wall"** (kiosk): the default is the `wall` layout. On smaller screens in kiosk mode, the respective default layout.

Default layouts contain only widgets whose data source exists on the host (for example no `vms.list` without libvirt); the freed space is closed by vertical compaction.

### 8.4 Edit mode

Start: button "Edit layout" in the page header or key `E`. Reference: `mockup/overview.html` (click the button).

1. Below the page header the **edit bar** appears (44 px, `accent-bg`, border `line-accent`): grip icon, "Edit mode", hint text, on the right "+ Add widget", "Reset to default", "Discard", "Save" (primary). To its left the profile selector ("Default ▾", "Save as new profile").
2. The grid shows **row lines** (`line-1`) as a background. Every widget gets a dashed outline in `line-accent` (2 px offset), the pointer becomes a grab hand, and a corner handle appears at the bottom right (10 px, accent).
3. Live updates continue; clicks inside widgets (drill-down) are switched off.
4. At the top right of every widget a small toolbar (`surface-3`, shadow): **Settings** (gear, opens a popover with the settings from the catalogue) and **Hide** (×).
5. **Dragging:** the widget lifts (`--cc-shadow-raised`, 2 % larger); the placeholder at the target is an area in `accent-bg` with a dashed outline. Other widgets give way in 160 ms.
6. **Resizing:** drag the handle; a tag shows the size "5 × 4". Going below the minimum size is not possible; the handle snaps.
7. **Add widget:** a drawer from the right with the catalogue, grouped (key figures, charts, lists, status). Per entry: a reduced live preview, name, one sentence, size. Already placed ones are marked and can be placed several times if they have settings (two `chart.net` with different interfaces). Add by click (lands at the first free place, the page scrolls there, the outline flashes once) or by dragging into the grid.
8. **Save** stores the layout of the current breakpoint. If only one breakpoint was edited, a dialog asks: "Apply to other screen sizes as well?" (default: no). **Discard** and `Esc` restore the state before editing; with unsaved changes a confirmation.
9. Keyboard: focus a widget (`Tab`), `Space` grabs, arrow keys move, `Shift`+arrow resizes, `Space` drops, `Del` hides.

Widgets for sources that are unavailable stay in the catalogue, carry the hatched pill with the reason there and, when placed, show the hatched block.

---

## 9. Motion

### 9.1 Tokens

| Token | Value | Use |
|---|---|---|
| `--cc-dur-1` | 90 ms | hover, colour change |
| `--cc-dur-2` | 160 ms | controls, tooltip, chip, segment, giving way in the grid |
| `--cc-dur-3` | 240 ms | drawer, dialog, sheet, state change of a panel |
| `--cc-dur-4` | 420 ms | page entry, first build of a chart |
| `--cc-dur-value` | 600 ms | number change, bar width, ring |
| `--cc-dur-live` | 2400 ms | one period of the live pulse |
| `--cc-dur-flow` | 2800 ms | light point on a map line (2.2–5 s by distance) |
| `--cc-ease-out` | `cubic-bezier(.22, 1, .36, 1)` | everything that appears or arrives |
| `--cc-ease-in-out` | `cubic-bezier(.65, 0, .35, 1)` | movement from A to B (segment, bar) |
| `--cc-ease-in` | `cubic-bezier(.55, 0, 1, .45)` | everything that disappears (half the duration) |
| `--cc-stagger` | 28 ms | offset per panel on page entry, at most 10 steps |

### 9.2 Which animation where

| Occasion | Animation |
|---|---|
| Page entry | panels: opacity 0 → 1 and 6 px from below, `dur-4`, `ease-out`, staggered in reading order. Only on an area change, not on a data update |
| Area change | old content fades out in 90 ms, new content enters. Status bar and sidebar stay still |
| A number changes | digits count to the new value in `dur-value` (only if the jump is > 0.5 % of the value range, otherwise a direct change). Key figures from `text-xl` additionally `cc-value-flash` once (colour briefly `accent-strong`). Table values change without animation |
| Bar, ring | width or arc length in `dur-value`, `ease-in-out` |
| Status change | pill and dot cross-fade in `dur-3`. On a change to warning/critical the panel border lights up once for 1.2 s in the status colour (inner line, no blinking) |
| Live dot | the core stands; a second circle grows to 2.6 times the size and fades, 2.4 s, endless. In sync across the app (shared `animation-delay` base) |
| Live chart | the curve glides to the left, see §9.3 |
| New list entry (event, log, connection) | height 0 → row height and opacity in `dur-3`, plus a 600 ms `accent-bg` highlight that fades. With more than 5 new entries per second the animation is dropped |
| Hover on a panel (clickable) | border `line-1` → `line-3`, surface → `surface-2`, `dur-2` |
| Tooltip | opacity and a 2 px offset, `dur-2`, delay 300 ms (none for charts) |
| Drawer / dialog | drawer: 24 px from the right + opacity, `dur-3`. Dialog: scale 0.97 → 1 + opacity; the backdrop fades in |
| Skeleton | the shimmer travels from left to right in 1.6 s, linear |
| Map: line | the light point runs from the origin to the server, fades in at the start and out at the end. Arrival: the server halo pulses once |
| Map: new marker | grows from 0 to its target size in `dur-4`; a ring runs outwards once |
| Disk activity | a 3 px dot in the glyph blinks in proportion to the I/O rate, at most 2 Hz |
| Dragging a widget | lift in `dur-2`, widgets giving way `dur-2` |

**Limits**

- Only `transform`, `opacity` and colours are animated. Exceptions: bar width (through `transform: scaleX` with `transform-origin: left`), list height for new entries.
- No animation lasts longer than 600 ms, except the live pulse, skeleton and map lines.
- Nothing blinks hard. Nothing bounces, overshoots or rotates (exception: the icon of a running action).
- No parallax, no animated background, no particles.
- At most 40 map-line effects and 12 live dots run at once in the visible area. Panels outside the visible area pause their chart updates (IntersectionObserver) and catch up without animation when they re-enter.
- If the tab is in the background (`document.hidden`), charts are not drawn; on return a single rebuild without animation.

### 9.3 Live charts without flicker (ECharts)

1. One ECharts instance per chart, created **once** (`renderer: 'canvas'`). Never destroy it on a data update or rebuild it with `notMerge: true`.
2. X axis `type: 'time'` with a fixed window (`min` = now − range, `max` = now). Per interval: append the new point, remove the oldest, advance `min`/`max`, all in **one** `setOption` containing only the changed parts (`series[].data`, `xAxis.min/max`).
3. `animation: true`, `animationDuration: 420` (first build), `animationDurationUpdate` = polling interval (e.g. 2000), `animationEasingUpdate: 'linear'`. The curve thus glides evenly instead of jumping.
4. Y axis: fixed 0–100 for percentages. Otherwise a "nice" upper bound (1 – 2 – 5 × 10ⁿ) that grows only when a value exceeds it and shrinks only after the maximum has stayed below 40 % of the bound for 30 s. The axis therefore does not jump with every value.
5. `sampling: 'lttb'`, `showSymbol: false`, `large: true` from 2,000 points, at most 600 points per series in the live window.
6. Tooltip and crosshair stay at the pointer position during the update (`tooltip.transitionDuration: 0`; the value follows).
7. Colours come from the CSS variables (`getComputedStyle`), bundled in a hook `useChartTheme()` that re-reads on a theme change and calls `setOption` with the colours.
8. Resizing through a ResizeObserver with a 100 ms debounce, `chart.resize({ animation: { duration: 0 } })`.
9. With reduced motion: `animation: false`; values change in step with the interval without gliding.

Sparklines (own canvas): on every interval the curve is shifted one point width to the left within the interval duration using `requestAnimationFrame`. All sparklines share **one** rAF loop.

### 9.4 Reduced motion

Active with `prefers-reduced-motion: reduce` (when the setting is "System") or with the setting "reduced" (`data-motion="reduced"`). The setting "full" (`data-motion="full"`) overrides the operating system.

| Element | Behaviour |
|---|---|
| Page entry, drawer, dialog, tooltip | appear immediately |
| Numbers, bars, rings | jump to the new value |
| Charts | no glide animation, update in step |
| Live dot | stands still, plus the text "Live" |
| Map lines | stay visible, light points are dropped; new accesses are shown only by the "Latest" row |
| Skeleton | plain, without shimmer |
| Disk activity | the dot is lit continuously while I/O > 0 |
| Kiosk tour | hard cut |

All information is retained; only the motion is dropped.

---

## 10. Interaction

### 10.1 Hover and tooltip

- Every truncated text, every icon without a label, every pill with a reason has a tooltip. Appearance: `surface-3`, radius 7 px, 12 px, at most 280 px wide, `--cc-shadow-popover`.
- Related elements highlight together: hovering a consumer in the RAM legend highlights its segment in both bars; all others drop to 35 % opacity. The same for top lists ↔ chart series, thread cell ↔ heatmap row, map marker ↔ table row.
- On touch devices a tap replaces hover (the tooltip stays until a tap elsewhere); a second tap triggers the action.

### 10.2 Drill-down

Every Overview widget leads, by a click on the header arrow (and KPI tiles as a whole), into its area, to the right place and with the right filter:

| From | To |
|---|---|
| KPI CPU, system load | Hardware (top) |
| KPI RAM, RAM budget | Hardware › RAM (anchor) |
| Thread cell | Hardware, thread highlighted |
| Owner bracket of a VM | VMs, that VM's card focused |
| KPI network | Network |
| Throughput chart | Traffic, same range |
| External access, one kind | Geo Map, filtered to this kind |
| Disk row | Storage, disk drawer open |
| Container row | Docker, details drawer open |
| Alert card | Alerts; the card's jump link leads to the cause |
| Event | Logs, filtered and positioned on the event |
| Status-bar cell | see §5.2 |

The state is entirely in the URL (area, filters, range, open drawer). The browser's "Back" restores the previous state including the scroll position.

### 10.3 Keyboard

Shortcuts do not act while an input field has focus. `?` shows the overview as a dialog.

| Key | Action |
|---|---|
| `Ctrl+K` (macOS `⌘K`) | command palette |
| `1` … `9`, `0` | Overview, Hardware, Network, Traffic, Geo Map, Docker, VMs, Storage, Logs, Security |
| `D` | Custom Dashboard |
| `A` · `S` · `,` | Alerts · Services · Settings |
| `/` | focus the page's search field |
| `Ctrl+B` | collapse/expand the sidebar |
| `[` · `]` | shorter · longer time range |
| `P` | pause / resume live |
| `T` | switch theme |
| `F` | kiosk mode; on Custom Dashboard pages: present |
| `E` | edit layout (Overview) |
| `I` · `O` · `B` | Geo Map: inbound · outbound · both |
| `J` / `K` or `↓` / `↑` | select a row in a table, log stream or list |
| `Enter` | open the detail |
| `Esc` | close drawer, dialog, palette, edit mode, kiosk (innermost first) |
| `?` | show keyboard shortcuts |

Focus: visible only with keyboard use (`:focus-visible`), a 2 px accent ring with a 2 px offset in the background colour. Tab order: skip link "Skip to content" → status bar → sidebar → page header → content in reading order.

### 10.4 Confirmations for container actions

| Action | Confirmation | Dialog content |
|---|---|---|
| Start | none | – (toast with the result) |
| Restart | dialog | "Restart container 'X'?" · "The service will be unreachable for a few seconds." · facts |
| Stop | dialog | "Stop container 'X'?" · "The service will no longer be reachable." · facts |
| Stop/restart of a **critical** container | dialog with input | additionally a red note and a field: "Type the name to confirm" |

- **Facts** (sunken list): dependent proxy hosts (domains), active connections, running since. If there is no dependency, it says "No proxy hosts, no active connections".
- **Critical** containers are detected by role, not by a fixed name list: the container that serves the host's own DNS ("DNS for the whole network will fail"), the reverse proxy ("All domains will become unreachable") and any container the user marks as critical in Settings (suggested: password managers).
- The action button is in danger style, labelled with the verb ("Stop", "Restart"), never "OK" or "Yes". Focus on opening is on "Cancel".
- During execution: the button shows a spinning icon and "stopping …"; the dialog stays open until the response (at most 30 s, then an error text).

### 10.5 Time-range synchronisation

- The range in the page header applies to all charts of the page and is in the URL (`?range=24h`). It is remembered per area.
- Crosshair: all time series of a page are linked through `echarts.connect(group)`. Hovering in one chart shows the line and tooltip at the same time in all others.
- Zoom: a range dragged in one chart zooms all linked charts of the page. A chip "16:02 – 16:14 ✕" appears in the page header to reset. Tables and lists of the page filter to the same range if they are time-related (Traffic, Geo Map, Logs).
- A panel can unlink itself (choose a range in the panel header); it then shows a chain icon "unlinked" and no longer takes part in zoom and range changes.
- Live windows (≤ 1 h) advance. As soon as the user zooms, advancing stops; the header shows "Paused · Back to live".
- Overview: the range in the page header applies to all widgets with a history that have not set their own.

---

## 11. Large data volumes

| Means | Rule |
|---|---|
| **Virtualisation** | tables and lists from 100 entries, the log stream always. Fixed row heights. In the DOM at most the visible rows + 10 overscan per direction |
| **Aggregation on the server** | charts never receive more than 600 points per series. Resolution by range: 1 h = 2 s, 6 h = 30 s, 24 h = 1 min, 7 d = 10 min, 30 d = 1 h. Aggregate = mean, plus the maximum as a thin second line (40 % opacity) for CPU, RAM, temperature, traffic, so that peaks stay visible |
| **Top N + "Others"** | lists and stacked charts show at most 8 entries; the rest becomes "Others (16)". A click on it opens the full table |
| **Grouping** | logs: identical messages to `×n`. Connections: switch "group by service" (one row per service with a count, expandable). Accesses: grouped by source and target. Interfaces: many veth interfaces collapsed into one row |
| **Progressive disclosure** | level 1 key figure (Overview) → level 2 panel in the area → level 3 drawer with details → level 4 raw data (log row, SMART table). No level shows more than its decision needs |
| **Incremental loading** | history (alerts, logs, accesses): 200 entries per request, more on scrolling (hint row "Loading older …" as skeleton rows). No pagination |
| **Server-side search** | full text in logs and accesses runs on the server; the interface shows the hit count and the first 200. Local filtering only for fully loaded lists (containers, interfaces, connections) |
| **Throttling** | live lists update at most twice per second in blocks. When behind, a chip "n new" appears instead of shifting the view |
| **Map** | cluster markers (< 14 px apart), at most 300 markers and 40 lines; beyond that only the most frequent, with the hint "212 more places from zoom 3" |
| **Export instead of display** | for anything above 10,000 rows the interface offers an export instead of loading further |

Browser memory: the live buffer per series holds at most 1,800 points (1 h at 2 s). On leaving an area its chart instances are disposed (`dispose`).

---

## 12. Micro-copy and tone

### 12.1 Rules

- English is the source language and the default; German is an optional translation. Every user-facing string is written in English and passed through the translation function; missing translations fall back to English. Never build sentences by concatenating translated fragments; use placeholders.
- Factual and brief. No exclamation marks, no emojis, no filler ("Oops", "Unfortunately").
- Do not address the user where it can be avoided ("No active alerts" rather than "You have no alerts"). Prompts are imperatives without a pronoun ("Retry", "Reset filters").
- First **what**, then **why**, then **what instead**. One statement per sentence.
- Navigation names are English in every locale (Overview, Hardware, Network, Traffic, Geo Map, Docker, VMs, Storage, Logs, Security, Alerts, Services, Settings). Established admin terms stay English in every locale (Container, Image, Uptime, Health, Load, SMART, Parity check, Share, Pool, Mirror, Proxy host).
- Log severities: DEBUG, INFO, WARNING, ERROR, CRITICAL (uppercase, as in the sources, never translated). Alert levels: Notice, Warning, Critical.
- Status words in pills are lower case: "running", "stopped", "crashed", "restarting", "unhealthy", "off".
- Buttons name the action with a verb: "Stop", "Save", "Acknowledge". Never "OK", "Yes", "Submit".
- Technical details (error code, path) go on their own mono line, not into the sentence.
- Estimates are marked as such: "≈ 14 h left", "~25 GB". Measured values carry no sign.
- Strings that come from the server (source reasons, alert titles) are already localised by the server and are rendered as they are.

### 12.2 Texts for "unavailable"

Structure: **title** (what) · **sentence** (why) · **instead** (if there is something). `<…>` are placeholders filled from data.

| Place | Pill | Title | Sentence | Instead |
|---|---|---|---|---|
| Passed-through GPU | No host telemetry | Passed through to VM <name> | The card is bound to the VM through vfio and invisible to the host. Utilisation, temperature and memory cannot be measured here. | Read the values inside the VM (e.g. `nvidia-smi`) |
| Integrated GPU power | not measurable | – | This GPU has no power counter of its own. | CPU power (package) includes the integrated GPU |
| Integrated GPU temperature | = CPU package | – | No sensor of its own. The CPU package temperature is shown. | – |
| Fans | no sensor | No fan data | No fan sensor is exposed to the host (<detected reason, e.g. "the sensor bus is disabled by a boot parameter">). | – |
| Volume per connection | not recordable | – | Connection-tracking accounting is switched off on the server. The Command Center does not change server settings. | Traffic per container and interface under Traffic |
| Firewall logs | Source not present | No firewall logs | Unraid logs no packet-filter events. The category stays visible to make clear that nothing is monitored here. | Failed logins and scanners are under Security |
| Origin behind a tunnel | Origin hidden | Origin hidden · tunnel | These accesses arrive via `<tunnel address>`. The real source is not in the proxy logs and is not estimated. | – |
| Private IP | LAN | – | Private addresses are never located. | – |
| Approximate location | country only | – | Only the country is known for this address. The marker is placed at the centre of the country. | – |
| Operator of a destination | not known | – | The geo database (DB-IP City Lite) contains no operator and no ASN. | – |
| VPN endpoint | VPN endpoint | – | The destination is the VPN endpoint. Where the traffic goes after that is not visible. | – |
| Traffic of a host-network container | Network not separable | – | This container uses the host network. Its traffic cannot be separated from the host and is listed under "Host". | – |
| Backup target on a remote share | not checkable | Target folder is not checked | The target is on a remote share that is only reachable while that machine is running. | Result of the last run from the log |
| Unnamed mainboard sensors | – | – | The mainboard provides no sensor names. The numbers follow the driver's order. | Assign names in Settings |
| Range without data | No data | – | Data available only since <date>. | – |
| Outage in a history | No data | – | No data <from>–<to> (server unreachable). | – |
| Geo database missing | No geo database | No Geo-IP database loaded | Without a database, addresses cannot be assigned to a place. Counters and the table keep working. | Button "Load database" |
| ntfy topic | – | – | Topic: taken from Unraid (not viewable). | – |

### 12.3 Further standard texts

| Occasion | Text |
|---|---|
| Empty: alerts | No active alerts |
| Empty: filter | No entries for this filter · "Reset filters" |
| Empty: logs live | Waiting for new entries … |
| Error: source | "<source> not readable" · "The file could not be opened. The other areas are not affected." · `EACCES · <file> · since 16:12:04` · "Retry" |
| Stale | As of 16:12:04 |
| Disconnected | Connection to the server lost · Retrying in 4 s · last data 16:19:42 |
| Back | Reconnected |
| Action ok | <container> restarted · running again · 4.2 s |
| Action failed | Stop failed · Socket proxy: 403 – action not allowed |
| Copied | Copied |
| Session expired | Session expired. Please sign in again. |
| RAM note (hosts without swap) | VM memory is reserved permanently. Without swap the server can freeze when memory runs out. |
| Read-only (VMs) | Display only. Control VMs in the Unraid WebGUI. |
| No blocking (Security) | Observation only. The Command Center blocks nothing. |

The app contains no sample values. The label "Design-Mockup – Beispielwerte" exists only in the mockups.

---

## 13. Accessibility

- Text contrast at least 4.5:1 (`text-1` to `text-3`, status text colours), large key figures 3:1. Control borders and bars against their surroundings at least 3:1 in the state that carries information (fill, focus).
- Status never by colour alone (§2.3). Chart series additionally by legend, tooltip and optionally dash style. The kinds on the map by shape and line style.
- Fully operable by keyboard, visible focus, focus trap in dialog and drawer, focus return.
- Semantics: `header`, `nav`, `main`, panels as `section` with `aria-labelledby`. Tables are real tables with `scope`. Icon buttons have an `aria-label`. Pills contain the status word as text. The `lang` attribute of `<html>` follows the active locale.
- Live values are not announced (no `aria-live` on key figures). `aria-live="polite"` only for: new alerts (critical `assertive`), results of the user's own actions, connection status.
- Charts have `role="img"` and a text summary ("CPU utilisation over the last hour: currently 23%, minimum 9%, maximum 78% at 16:02"). A button in the panel menu, "Show as table", shows the values.
- Touch targets at least 44 × 44 px. Zoom up to 200 % without loss (rem dimensions).
- Respects `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-color-scheme`, `prefers-contrast: more` (then `line-1` → the value of `line-2`, `line-2` → `line-3`, `text-3` → `text-2`).

---

## 14. Notes for the implementation

- **Tokens:** use `design-tokens.css` unchanged and include it after `@import "tailwindcss"`. The Tailwind default colours are deliberately switched off there (`--color-*: initial`). Components use utilities such as `bg-surface-1`, `text-fg-2`, `border-line-1`, `text-warn-fg`, `bg-crit-bg`, `rounded-lg`, `shadow-panel`, `font-mono`, `num`, `val`, `label-micro`, `hatch`, `glass`, `raster`.
- **Root:** `<html lang data-theme data-density data-motion data-glass data-kiosk-scale>`. The app's root element carries `raster`.
- **Icons:** `lucide-react`, size 18 px in navigation and panels, 14 px in buttons and chips, 12 px in pills. Stroke 1.6 (12 px icons: 2). No filled icons, no second icon family. Disk glyphs are separate SVG components (§6.10).
- **ECharts:** include only the modules needed (`LineChart`, `BarChart`, `HeatmapChart`, `ScatterChart`, `EffectScatterChart`, `LinesChart`, `MapChart`/`GeoComponent`, `GridComponent`, `TooltipComponent`, `DataZoomComponent`, `MarkLineComponent`, `MarkAreaComponent`, `VisualMapComponent`, `CanvasRenderer`). A shared wrapper `<TimeSeries>` sets all requirements from §6.5 and §9.3 so that no chart deviates.
- **Data quality in the data model:** every metric arrives from the server with a state `ok | degraded | unavailable | error | stale`, a reason key and a timestamp. The interface derives the presentation of §6.20 from that alone and invents no substitute values. `null` is shown as `–`, never as `0`.
- **Instance neutrality:** no server names, VM or container names, domains, IP addresses or hardware models in code or copy. Everything is derived from data or described generically. Panels and widgets for hardware or services that a host does not have are either omitted (optional features such as SR-IOV, DNS statistics) or shown as "unavailable" with the reason (expected measurements such as fans or GPU telemetry).
- **No sample values** in the app, not even as placeholders in charts before the first value (skeletons exist for that).
- **Mockups:** the mockups' HTML/CSS may serve as a template for structure and dimensions. The short variable names used there (`--s1`, `--t2` …) are abbreviations of the tokens and are not adopted. The mockups' sample curves (random generator in the inline script) are not adopted.

---

## 15. Acceptance against the design

Every item must be answered with yes.

**Foundations**
- [ ] Component code contains no hex value and no Tailwind default colour; all colours, dimensions and durations come from the tokens.
- [ ] Geist and Geist Mono are served locally; no foreign domain appears in the network tab (no map tiles either).
- [ ] All numbers are tabular; when a value changes, no neighbouring element moves.
- [ ] Numbers, units, dates and durations follow §3.4 in both locales (English: `1,284.5`, `77%`, `17 Dec 2026`; German: `1.284,5`, `77 %`, `17.12.2026`; narrow space before units; `–` for missing values); switching the language reformats every visible value without a reload.
- [ ] Dark is the default; light looks fully designed (charts, map, heatmap, hatching) and switches without a reload.
- [ ] The code contains no instance-specific name, address, domain or hardware model.

**Shell**
- [ ] The status bar shows server name, IP, system status, uptime, clock, CPU temperature, GPU temperature (with its substitute or unavailable marking where applicable), containers, connections, critical warnings; it stays visible while scrolling.
- [ ] Sidebar expanded 232 px, collapsed 64 px, on mobile as a bottom bar with "More". VMs is its own area after Docker.
- [ ] Layout checked at 375, 768, 1024, 1440, 1920, 2560 × 1440 and 3840 × 2160. No horizontal scrolling of the page.
- [ ] At 2560 × 1440 and 3840 × 2160 Overview fits in kiosk mode without scrolling; 4K is the QHD view enlarged 1.5 times.
- [ ] Kiosk mode: `F`, `?kiosk=1`, without sidebar and page header; nothing depends on hover.

**Signature and states**
- [ ] Live panels carry the live mark and live dot; non-live panels carry neither.
- [ ] Hatching occurs exclusively for "unavailable / no measurement".
- [ ] Where they apply on the host, a passed-through GPU, integrated-GPU power, fans, volume per connection, firewall logs, tunnel origin, host-network traffic and a remote backup target show the text from §12.2 with the reason.
- [ ] The six states loading, empty, unavailable, error, stale, disconnected are visibly different and match `mockup/components.html`.
- [ ] Nowhere is there an invented or estimated value or one filled with 0. Estimates carry "≈" or "~".
- [ ] Status colours never appear without an icon or word; status dots have their own shape per status.
- [ ] In the normal state no yellow and no red is visible on Overview.

**Charts and motion**
- [ ] Live charts glide evenly, without a rebuild, without a jumping Y axis, without flicker (observed for 10 min).
- [ ] Download is cyan everywhere (`series-1`), upload violet (`series-2`), VMs apricot (`series-3`).
- [ ] Crosshair and zoom are in sync between the charts of a page; the range is in the URL.
- [ ] With "Reduce animations" nothing moves on its own any more; all information is retained.
- [ ] Glass (blur) exists only on the elements named in §4.5; no panel in the grid is translucent.
- [ ] With 24 container cards and running charts scrolling stays smooth (≥ 50 frames/s on a laptop); background tabs do not draw.

**Overview**
- [ ] Widgets can be moved, resized (with a minimum size), hidden, added, configured; the layout is stored per breakpoint and profile; "Reset to default" restores §8.3.
- [ ] The RAM budget shows the committed maximum per consumer, current usage, thresholds 85 % / 92 % and reclaimable cache as a blue hatched segment; on hosts without swap also "No swap" and the note.
- [ ] The thread heatmap groups all logical CPUs by owner (host, each running VM, pinned containers) from live pin data, with exclusive groups marked.
- [ ] Every widget leads by a click to the right place (§10.2).

**Areas**
- [ ] Geo Map: the four inbound kinds differ in marker, line and legend; tunnel accesses have no marker but a prominent counter; private IPs are never located; "IP Geolocation by DB-IP" is always visible and linked.
- [ ] Geo Map outbound: the default is "Inbound"; outbound destinations are triangles with a dash-dot line and arrowhead in `--cc-map-outbound`; the light point runs away from the server and only once per new connection; existing connections do not animate again.
- [ ] Geo Map outbound: inbound and outbound are added nowhere; the switch acts on map, timeline, side panels and table; "Destinations by container" highlights the container's lines on hover and filters on click.
- [ ] Geo Map outbound: "Operator" and "Volume" are hatched with a reason; times are called "First seen / Last seen"; host-network containers are listed under "Host"; destinations of VPN containers are marked "VPN endpoint"; at most 25 outbound lines and 6 new light points per sample.
- [ ] Network: the Volume column is hatched and explained when accounting is unavailable; connections can be filtered and searched and are assigned to a service.
- [ ] Docker: stop and restart ask for confirmation, with dependencies in the dialog; critical containers require typing the name; the Command Center cannot stop itself.
- [ ] VMs: no control action; "What if" warns when a powered-off VM would not fit next to the running ones.
- [ ] Storage: HDD, NVMe, SSD and flash are distinguishable by glyph; fill level with ticks at 80 / 90 %; parity check with progress, rate, time left, errors.
- [ ] Logs: the live stream freezes on scrolling and shows "n new"; grouping `×n`; five severities as in §6.12; detail drawer; export; categories without a source hatched.
- [ ] Security: a state in three levels with a checklist instead of a numeric score; no block button.
- [ ] Alerts: rule editor as a sentence with a preview; the ntfy topic appears nowhere.
- [ ] Services: dead proxy targets are at the top with a reason; the DNS statistics state their start time.
- [ ] Settings: the data-source table gives the reason for every missing source; the language can be switched.
- [ ] Login and first-time setup match §7.14; error messages do not reveal whether the user name or the password was wrong.

**Accessibility**
- [ ] All functions are reachable by keyboard; focus is always visible; `Esc` closes the innermost element.
- [ ] Contrast check for `text-1` to `text-3` and the status text colours passed in both themes (≥ 4.5:1).
- [ ] Charts have a text summary and "Show as table".
