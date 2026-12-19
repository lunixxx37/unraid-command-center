# Custom Dashboard – Design Specification

Design specification for the feature **Custom Dashboard**, a visual dashboard studio inside Unraid Command Center. It extends the design language "LEITSTAND" and is binding for the implementation of this feature.

All server names, addresses, workloads and figures in this document and in the mockups are **examples** (host `tower`, `192.168.1.x`). The app derives every name and value from live data.

**Related files**

| File | Role |
|---|---|
| `docs/design/custom-dashboard.md` | this document |
| `docs/design/design-system.md` | LEITSTAND rules. They apply unchanged unless this document says otherwise |
| `docs/design/design-tokens.css` (code: `web/src/styles/tokens.css`) | all tokens. This feature adds **no new global tokens**. It needs one selector change (the dark set also matches `[data-theme="dark"]`, §6.2), a small rule block that re-declares the alias tokens on the dashboard root (§8.2), and it overrides token values on the dashboard root |
| `private/cd/mockup/dashboards.html` | visual reference: management screen with import review and card menu |
| `private/cd/mockup/editor.html` | visual reference: editor with library, canvas (12 widgets, one selected), properties panel, colour picker |
| `private/cd/mockup/presentation.html` | visual reference: presentation mode with the preset "NOC Command Center" |

The mockups are static references and are not shipped. Their short class names and seeded sample curves are not adopted. **Precedence on conflict:** this document → `design-system.md` → tokens → mockups.

Section numbers written as "DS §x" refer to `design-system.md`. Items written as "G1 … G14" refer to the constraints in `private/cd/analysis-gaps.md`.

**Markers used in this document**

- **[verify]** – the behaviour is inferred from library types or documentation and must be confirmed in a prototype before dependent work starts. Every such item names its fallback. All of them are collected in Appendix A.
- **[backend]** – needs server work that does not exist today. The feature ships without it; the interface behaves as written for the missing case. Collected in Appendix A.
- **Sizes** are given in KiB (1 KiB = 1,024 bytes) in this document and in the interface.

---

## 1. Principles and identity

The Overview page answers "how is my server?" with a layout the product chose. A Custom Dashboard answers "what do **I** want to watch?" with a layout the user builds. The studio must feel like arranging instruments on a control-room wall, not like filling in an admin form.

| # | Principle | What it means here |
|---|---|---|
| 1 | **The canvas is the dashboard** | The editor renders the same components, in the same theme, with the same live data as the finished dashboard. There is no schematic stand-in and no separate preview renderer. Editor chrome lies on top of the real thing and can be hidden with one key |
| 2 | **Direct manipulation first** | Position, size, order and membership are changed on the canvas. The properties panel is for everything that has no spatial meaning. No setting requires a modal |
| 3 | **Honesty survives customisation** | A user can restyle almost everything, but cannot restyle the truth. Hatching still means "unavailable" and cannot be recoloured, removed or used as decoration. Status colours stay fixed. A widget without a data source says so on the canvas, in the library and on the wall |
| 4 | **The theme is a starting point, the tokens are the mechanism** | Presets and user colours override the existing `--cc-*` token values on the dashboard root. Every DOM-rendered component follows without knowing about it. Canvas-drawn charts read the same values through a scoped chart theme (§6.2) |
| 5 | **Nothing is lost** | Every change is undoable, drafts are stored continuously, saved versions can be restored, and the save state is visible at all times in one fixed place |
| 6 | **Calm chrome** | Editor chrome uses only the accent (selection, focus) and neutral surfaces of the **app** theme. It never uses status colours except for real problems (invalid drop, save failed). It is rendered outside the themed and scaled dashboard element (§5.4.3), so a user theme or the zoom level can never change its colours or its size |

**What makes it recognisably Unraid Command Center**

- The **instrument bar** idiom from the status bar is reused for the save state and the canvas footer: uppercase micro label above, mono value below.
- The **live mark** stays on every live widget on the canvas, also while editing.
- **Groups** on the canvas use the existing **owner bracket** (thin line with a label above the group).
- The **measuring grid** becomes functional: while dragging, the dot grid of the app is replaced by the column and row grid of the dashboard.
- Dashboard thumbnails are **blueprints** drawn from layout data in the dashboard's own colours, not screenshots.

**Not allowed:** native `<select>`, native colour inputs, browser confirm/alert dialogs, wizard dialogs, nested modals, a settings page per widget, thumbnails that show fake data, any free HTML or script input.

---

## 2. Information architecture

### 2.1 Sidebar entry

| Property | Value |
|---|---|
| Label | **Custom Dashboard** (English in every locale, like all navigation names) |
| Position | group "Situation", directly below Overview |
| Icon | lucide `layout-template`, 18 px, stroke 1.6 |
| Key | **`D`** |
| Route | `/dashboards` |
| Counter | none. A 6 px accent dot at the right while a draft with unsaved changes exists (tooltip "Unsaved draft in ‘<name>’"). `NavItem` gets a badge slot for it (§16.2) |
| Mobile | not in the bottom bar; appears in the "More" sheet as the second entry |

`D` does not clash with any global or page key (taken: `1`–`9`, `0`, `A`, `S`, `,`, `P`, `T`, `F`, `?`, `E` on Overview, `I`/`O`/`B` on Geo Map, `J`/`K` in lists). The command palette gets the area entry automatically and additionally one entry per dashboard ("Dashboard · <name>") and the actions "New dashboard" and "Present <default dashboard>".

**Shell-level summary.** The draft dot and the per-dashboard palette entries need data on every page. The shell fetches `GET /api/dashboards/summary` once after sign-in (per dashboard: id, name, default flag, has-draft flag, saved revision; no documents) and refreshes it after every dashboard mutation of this browser and through the revision poll of §4.

**Updates to `design-system.md` that ship with this feature**

- DS §5.3, §10.3 and the help dialog: add `D`.
- DS §5.5 and §10.3: `F` starts presentation mode on Custom Dashboard pages and keeps the meaning "big-screen mode" everywhere else.
- DS §10.5: the range parameter is `?range=` (the document says `?t=`; the code uses `?range=`).
- DS §5.1: "full width, no max-width" gets the listed exception "a Custom Dashboard with width *Constrained*".

### 2.2 Routes and modes

The dashboard and the mode are **query parameters**, not path segments, so switching dashboards or modes does not remount the page (G4).

| URL | Screen |
|---|---|
| `/dashboards` | the default dashboard in view mode. Without any dashboard: the management screen |
| `/dashboards?view=all` | management screen (§3) |
| `/dashboards?d=<id>` | dashboard `<id>` in view mode (§4) |
| `/dashboards?d=<id>&mode=edit` | editor (§5) |
| `/dashboards?d=<id>&present=1` | presentation mode (§10). Optional `&rotate=1` starts the saved rotation. Usable as an autostart URL for a wall display; opened from a URL it runs chrome-free **inside the window**, because browsers grant API fullscreen only on a user gesture (§10.1) |
| `…&range=<range>` | optional on view and presentation: overrides the dashboard's default time range (§6.4) |
| `/dashboards…?kiosk=1` | kiosk mode hides the page header and with it the switcher, Edit and Present. On Custom Dashboard pages `kiosk=1` is therefore redirected (history replace) to presentation of the addressed dashboard, or of the default dashboard when no `d` is given. The management screen is not available in kiosk mode |

```
Custom Dashboard (D)
├── View            the default dashboard, real size, interactive          [Edit] [Present] [switcher]
├── All dashboards  cards, templates, import                               [New dashboard] [Import]
├── Editor          toolbar · library | canvas | properties                [Build | Design]
└── Presentation    fullscreen, no chrome, optional rotation
```

### 2.3 Structure of a dashboard

```
Dashboard
├── id, name, default flag, default time range, design (theme values, layout values, background), presentation settings
├── sections[]            ordered; a dashboard always has at least one (the first may be untitled)
│   ├── id, title, collapsed, style
│   └── items[]           widget: id, type, settings (general / appearance / data / visualization)
│                         group:  id, label, bracket settings, members[] (widgets; groups do not nest)
├── layouts               desktop (always present) · tablet (auto or custom) · mobile (auto or custom)
│                         per section item: x, y, w, h, hidden
│                         per group additionally: the member layout, relative to the group (§5.5)
└── background image      a reference to a stored asset (§8.7), never an address
```

**Identifiers.** Dashboard, section, widget and group ids are created in the browser by one helper `newId(prefix)`: 12 random bytes from `crypto.getRandomValues`, written as 24 hex characters after a type prefix (`d_`, `s_`, `w_`, `g_`). `crypto.randomUUID` and `crypto.subtle` are not used; they do not exist over plain HTTP (G2). The server only checks the form `/^[dswg]_[0-9a-f]{24}$/` and uniqueness.

Every operation that copies content creates **new ids and remaps every reference**: import, Duplicate dashboard, Duplicate section, duplicate or paste of widgets and groups, and "Save mine as a copy". References are: a member's group, the keys of all three device layouts, a widget's link-target dashboard, and the rotation list. A link target that points to the copied dashboard itself is remapped to the copy; a link target that cannot be resolved falls back to "Default area".

**Limits** (shown in the interface where they apply)

| Limit | Value | How it is measured |
|---|---|---|
| Dashboards per user | 50 | |
| Widgets per dashboard | 60 | group members count. A notice appears from 40: "Many live widgets can slow down older devices" |
| Sections per dashboard | 12 | |
| Dashboard document (draft or saved version) | 192 KiB | UTF-8 bytes of the serialised JSON **without** the background image |
| Background image | 1 MiB | length of the data-URL string after processing (about 768 KiB of image data; base64 adds one third). The editor scales to at most 3840 px on the long edge (§8.7) |
| Export / import file | 1.5 MiB | file size; a file holds the document and the embedded image |
| Image uploads | 60 uploads or 16 MiB per user and 24 h; 256 MiB of stored images in total | new images only; above the per-user quota the server answers `429`, above the total `507` |

Server side these need explicit per-route body limits, because the global limit is 256 KiB including the JSON wrapper: draft and save routes `bodyLimit` 256 KiB (document plus wrapper), image route 1 MiB + 64 KiB (data URL plus wrapper). There is no separate import route: an import uploads the embedded image through the image route and then creates the dashboard through the create route (256 KiB, cause `import`), so the export file is never sent to the server as a whole. A document that passes the file check but exceeds 192 KiB after normalisation is an import error (§12.2).

---

## 3. Dashboard management screen

Reference: `mockup/dashboards.html`. Standard shell (status bar, expanded sidebar).

### 3.1 Layout

```
┌ PAGE HEADER 56 ─ Custom Dashboard · "5 dashboards · default ‘Main Overview’ · last change 16:02" ── [⌕ Search] [Cards|List] [Import] [+ New dashboard] ┐
│ [IMPORT REVIEW – only after a file was chosen, inline, see §12]                                                                        │
│ DASHBOARDS ······································································· [Recently edited ▾]                                 │
│ ┌ card ┐ ┌ card ┐ ┌ card ┐ ┌ card ┐ ┌ card ┐      5 per row from 1440 px · 4 from 1280 · 3 from 1024 · 2 from 640 · 1 below            │
│ START FROM A TEMPLATE · one sentence                                                                                                   │
│ ┌ blank ┐ ┌ tpl ┐ ┌ tpl ┐ ┌ tpl ┐ ┌ tpl ┐ ┌ tpl ┐ ┌ tpl ┐ ┌ tpl ┐      8 per row from 1440 px, otherwise a horizontally scrolling row  │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Page margin 20 px, gap `--cc-gap`. Section labels use `label-micro`, height 28 px.
- Search filters cards by name as the user types (local, no request). Sort: Recently edited (default), Name, Created.
- **List view** (`DataTable`): name · widgets · theme · devices with a custom layout · last saved · state (Default, Unsaved draft, In rotation) · actions. Row height `--cc-row-h`.

### 3.2 Dashboard card

`Panel` variant `kpi` with hover (border `line-3`, surface `surface-2`). The card itself is **not** a button or link. The dashboard name is a link whose hit area is stretched over the whole card (stretched-link pattern); Open, Edit, Present and `⋯` are separate buttons that lie above that area. No interactive control is nested inside another.

| Part | Specification |
|---|---|
| Thumbnail | 16 : 9, radius 7 px, 8 px inset. **Blueprint**: one rounded block per widget at its desktop position, drawn with the dashboard's own background, panel, border and primary colours. Chart widgets carry a faint gradient in the primary or secondary colour, unavailable widgets are hatched, header-like widgets have no title stroke. Rendered from the stored layout (plain elements, no canvas capture, no live data) |
| Name | 14 px 500 `text-1`, one line, ellipsis. Double click or `F2` renames inline (field replaces the text, `Enter` saves, `Esc` cancels, empty or duplicate names are rejected inline) |
| Meta | 12 px `text-3`: "12 widgets · Midnight Dark · edited 2 min ago" |
| State pills | `Default` (accent pill with `star`), `Unsaved draft` (info), `In rotation` (off), `n unavailable sources` (hatched), device pills when a custom tablet or mobile layout exists |
| Default dashboard | additionally carries the live mark (24 × 1 px accent line at the top left) |
| Hover / focus | scrim over the thumbnail with three buttons: **Open** (primary), **Edit**, **Present**. On touch devices the buttons are always visible below the thumbnail |
| `⋯` menu | Edit `E` · Rename `F2` · Duplicate · Set as default · Export JSON — Reset to template (only for dashboards created from a template) · Delete … (danger text). The menu header repeats the dashboard name |

Keyboard: cards are a roving-tabindex grid (arrow keys move, `Enter` opens, `E` edits, `F` presents, `F2` renames, `Del` opens the delete confirmation, `Shift+F10` or the menu key opens the menu). These keys are handled by the capture handler of §5.7 in the scope *management*; they act only while a card has focus and are inactive while a modal, the menu or the inline rename field is open.

### 3.3 Actions

| Action | Behaviour |
|---|---|
| **Create** | "New dashboard" scrolls to and focuses the template row. Choosing a template or "Blank dashboard" creates the dashboard **immediately** and opens the editor. The name is the template name (§3.5; "Blank dashboard" yields the translated "New dashboard"), made unique ("Network Monitoring 2"). From then on the name is user data and is never translated again. There is no naming dialog; the name is selected for editing in the toolbar. An unused new dashboard that is left without any change is removed again silently |
| **Templates** | Blank · Main Overview · Network Monitoring · Hardware Monitoring · Security Dashboard · Docker Overview · Minimal Dashboard · Full Screen NOC Dashboard. Contents: §3.5. Each card: blueprint thumbnail, name, widget count, availability on this server ("all available" or "3 unavailable", the latter with a tooltip listing them; "checking …" while availability is unresolved, §6.5). Templates containing unavailable widgets are still offered; the widgets show their unavailable state (§7.2) |
| **Rename** | inline on the card, in the list, and in the editor toolbar |
| **Duplicate** | creates "<name> copy" next to the original, including the design, all device layouts and widget settings, with new ids (§2.3); the card flashes once (`accent-bg`, 600 ms). Toast with "Open" |
| **Delete** | `ConfirmDialog` (DS §6.15), danger action "Delete". Facts: widgets, last saved, saved versions that are removed with it, "Is the default dashboard: ‘<next>’ becomes the default" and "Is part of the rotation" where true. After deletion a toast "Deleted ‘<name>’" with **Undo** for 10 s. Implementation: a **server-side soft delete** (the row gets a deletion time and disappears from every list at once); Undo clears the mark; the server's `maintain()` job purges marked rows after 10 minutes. No client timer is involved, so closing the tab cannot leave a half-deleted dashboard |
| **Set as default** | immediate, toast "‘<name>’ is now the default". Exactly one default exists as soon as one dashboard exists |
| **Switch** | click a card; in view mode and in the editor the name in the header is a switcher (§4) |
| **Import / Export** | §12 |
| **Reset** | three different resets, never confused: *Discard changes* (editor, back to the last saved version, §11), *Reset to template* (card menu and editor `⋯`, restores the template's widgets, layout and design as a draft that must be saved; a version of the previous state is kept), *Reset style to preset* (Design mode, §8.4) |

### 3.4 Empty and special states

| State | Appearance |
|---|---|
| No dashboards yet | The "Dashboards" block is replaced by one centred line: icon `layout-template`, "No dashboards yet", "Pick a template below or start blank." The template row moves up and uses larger cards (4 per row) |
| Search without result | Empty state (DS §6.20): "No dashboard named ‘<query>’" · "Clear search" |
| Loading | skeleton cards in the shape of the later cards, after 150 ms |
| List could not be loaded | Error state (DS §6.20) with "Retry". Drafts kept locally are still listed, marked "kept locally" |
| File dragged over the page | the content dims to 40 %, a dashed accent drop zone fills the content area: "Drop a dashboard file to import" · ".json, up to 1.5 MiB" (the limit is read from `LIMITS.fileBytes`) |

---

### 3.5 Template contents

Templates are data files shipped with the app (`features/dashboards/templates/*.json`), in the export format of §12. Creating from a template copies the file with new ids. Rules for all templates:

- Positions are `x, y, w × h` in the **desktop** layout, in cells of the template's own column count. Tablet and Mobile are Auto. `y` restarts in every section.
- Widgets use their default variant and settings unless a note says otherwise. Titles are unset, so they render in the user's language (§5.6.3).
- Template names and preset names are proper names and stay English in every locale, like navigation names (DS §12.1). The template sentence and all other strings are translated.
- No template contains a widget whose data is never collected (VRAM Usage, GPU Power Consumption, GPU Fan Speed, §7.2). "May be unavailable" lists the widgets whose source depends on the server.
- Presentation settings are "Scale: Fit screen, Clock: Off" unless stated.

**Blank** – preset Midnight Dark, 12 columns, one section with a hidden header, no widgets.

**Main Overview** – preset Midnight Dark, 12 columns, default range 24 h, 13 widgets. May be unavailable: Global Traffic Map (no Geo-IP database), GPU Usage (no GPU telemetry).

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 (header hidden) | CPU Usage | 0, 0, 3 × 2 | |
| | RAM Usage | 3, 0, 3 × 2 | |
| | Network Throughput | 6, 0, 3 × 2 | |
| | Container Overview | 9, 0, 3 × 2 | |
| 2 "Network" | Traffic History | 0, 0, 7 × 5 | range Dashboard |
| | Global Traffic Map | 7, 0, 5 × 5 | variant Compact, period Dashboard |
| 3 "Hardware and workloads" | Disk Usage | 0, 0, 4 × 4 | |
| | System Temperature | 4, 0, 2 × 2 | |
| | GPU Usage | 6, 0, 2 × 2 | |
| | Array Status | 4, 2, 4 × 2 | variant State with parity progress |
| | Running Containers | 8, 0, 4 × 4 | sort CPU |
| | Recent Events | 0, 4, 6 × 3 | variant Compact |
| | Critical Errors | 6, 4, 6 × 3 | |

**Network Monitoring** – preset Cyber Blue, 12 columns, default range 24 h, 12 widgets. May be unavailable: the four Geo widgets (no Geo-IP database or no proxy log).

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 "Throughput" | Download Speed | 0, 0, 3 × 2 | |
| | Upload Speed | 3, 0, 3 × 2 | |
| | Active Connections | 6, 0, 3 × 2 | |
| | Network Errors | 9, 0, 3 × 2 | |
| | Traffic History | 0, 2, 8 × 5 | totals row on |
| | Network Traffic Distribution | 8, 2, 4 × 5 | by containers, entries 8 |
| 2 "Connections" | Network Interfaces | 0, 0, 6 × 4 | |
| | Active Connections | 6, 0, 6 × 4 | variant Table, scope external only |
| 3 "Origins" | Global Traffic Map | 0, 0, 6 × 6 | variant Compact |
| | Incoming Connections | 6, 0, 3 × 6 | |
| | Top Countries | 9, 0, 3 × 3 | variant Top 3 |
| | Top IP Addresses | 9, 3, 3 × 3 | |

**Hardware Monitoring** – preset Midnight Dark, 12 columns, default range 6 h, 14 widgets. May be unavailable: GPU Usage (no GPU telemetry), GPU Temperature (no temperature at all; otherwise it shows the substitute value).

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 "Processor and memory" | CPU Usage | 0, 0, 3 × 2 | |
| | RAM Usage | 3, 0, 3 × 2 | |
| | System Temperature | 6, 0, 3 × 2 | |
| | Uptime | 9, 0, 3 × 2 | variant Both |
| | CPU Core Usage | 0, 2, 5 × 4 | |
| | System Load | 5, 2, 4 × 4 | |
| | GPU Usage | 9, 2, 3 × 2 | |
| | GPU Temperature | 9, 4, 3 × 2 | |
| 2 "Storage" | Disk Usage | 0, 0, 4 × 4 | |
| | Disk Temperatures | 4, 0, 4 × 4 | |
| | SMART Status | 8, 0, 4 × 4 | variant Disk list with pills |
| | Disk I/O | 0, 4, 8 × 4 | |
| | Array Status | 8, 4, 4 × 2 | variant Detailed |
| | Storage Overview | 8, 6, 4 × 2 | variant Capacity stat |

**Security Dashboard** – preset Midnight Dark, 12 columns, default range 24 h, 9 widgets. May be unavailable: Global Traffic Map, Top Countries, Top IP Addresses, Incoming Connections (no Geo-IP database or no proxy log).

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 "Situation" | Security Events | 0, 0, 3 × 4 | variant Situation |
| | Failed Login Attempts | 3, 0, 4 × 4 | variant Bars per hour |
| | Security Events | 7, 0, 5 × 4 | variant Event list |
| 2 "Origins and logs" | Global Traffic Map | 0, 0, 8 × 6 | variant Full, direction Inbound |
| | Top IP Addresses | 8, 0, 4 × 3 | basis conspicuous addresses |
| | Top Countries | 8, 3, 4 × 3 | |
| | Incoming Connections | 0, 6, 4 × 4 | |
| | Critical Errors | 4, 6, 4 × 4 | |
| | Live Log Stream | 8, 6, 4 × 4 | minimum severity WARNING |

**Docker Overview** – preset Midnight Dark, 12 columns, default range 6 h, 9 widgets. All sources exist on every server that runs Docker; with Docker stopped the widgets show the state of DS §6.20.

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 (header hidden) | Container Overview | 0, 0, 3 × 2 | |
| | Container Status | 3, 0, 3 × 2 | variant Problems only |
| | CPU Usage | 6, 0, 3 × 2 | |
| | RAM Usage | 9, 0, 3 × 2 | |
| | Container CPU Usage | 0, 2, 6 × 4 | variant Lines (top 5) |
| | Container RAM Usage | 6, 2, 6 × 4 | |
| | Container Network Traffic | 0, 6, 4 × 4 | |
| | Running Containers | 4, 6, 4 × 4 | sort CPU |
| | Recent Events | 8, 6, 4 × 4 | kinds containers |

**Minimal Dashboard** – preset Minimal Dark, 12 columns, default range 24 h, 7 widgets, widget headers Compact. Nothing is expected to be unavailable.

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 (header hidden) | Clock | 0, 0, 4 × 2 | variant With date |
| | CPU Usage | 4, 0, 2 × 2 | |
| | RAM Usage | 6, 0, 2 × 2 | |
| | Network Throughput | 8, 0, 4 × 2 | |
| | Storage Overview | 0, 2, 4 × 2 | variant Capacity stat |
| | Container Overview | 4, 2, 4 × 2 | variant Count only |
| | Status Indicator | 8, 2, 4 × 2 | variant Tile, subject system status |

**Full Screen NOC Dashboard** – preset NOC Command Center, **24 columns** (the only template that does not use 12; positions below are in 24ths), default range 24 h, fold guide 16 : 9, sidebar Hidden, 14 widgets in 12 rows, so everything is above the fold. Presentation: Scale Fit screen, Clock Off (the dashboard has a Clock widget). May be unavailable: Global Traffic Map (no Geo-IP database). `mockup/presentation.html` shows a user's variation of this template with one widget replaced by an unavailable one.

| Section | Widget | x, y, w × h | Notes |
|---|---|---|---|
| 1 (header hidden) | Custom Header | 0, 0, 20 × 1 | variant Title with host name and system status |
| | Clock | 20, 0, 4 × 1 | variant With seconds, header Hidden |
| | CPU Usage | 0, 1, 4 × 2 | |
| | RAM Usage | 4, 1, 4 × 2 | |
| | Download Speed | 8, 1, 4 × 2 | |
| | Upload Speed | 12, 1, 4 × 2 | |
| | Container Overview | 16, 1, 4 × 2 | |
| | Array Status | 20, 1, 4 × 2 | |
| | Traffic History | 0, 3, 14 × 5 | |
| | Global Traffic Map | 14, 3, 10 × 5 | variant Compact |
| | Critical Errors | 0, 8, 8 × 4 | |
| | Failed Login Attempts | 8, 8, 5 × 4 | variant Bars per hour |
| | Disk Temperatures | 13, 8, 6 × 4 | |
| | Container Status | 19, 8, 5 × 4 | variant Problems only |

---
## 4. View mode

The dashboard at real size inside the normal shell.

- **Page header (56 px):** the title is the dashboard name with a `chevron-down`: it opens the **switcher** (popover 320 px: search field, list of dashboards with a 48 × 27 px blueprint, name, default star; footer "All dashboards" and "New dashboard"). Sub-line: "Custom Dashboard · 12 widgets · saved 16:02". Right: time-range switch (only when at least one widget follows the dashboard range; it starts at the dashboard's default range and writes `?range=`, §6.4), **Edit** (secondary, key `E`), **Present** (secondary, split button with rotation, key `F`), `⋯` (Duplicate, Set as default, Export JSON, All dashboards).
- **Keys:** `E` and `F` are handled by the capture handler of §5.7 in the scope *view*, so `F` starts presentation and never reaches the shell's kiosk toggle. All other shell keys keep working.
- **Content:** the dashboard root carries the theme (§6.2, §8.2) and its own background. With layout width "Full" it fills the content area edge to edge inside the page margin; with "Constrained" it is centred or left-aligned at its maximum width.
- **Sidebar setting per dashboard** (Design › Layout): *Normal* (default), *Collapsed*, *Hidden*. It is a **non-persistent override** in the shell state (`sidebarOverride`): it applies while this dashboard is viewed, is removed on leaving, and never writes `prefs.sidebarCollapsed`. With "Hidden", a 4 px hover strip at the left edge shows the sidebar as an overlay. `Ctrl+B` toggles the override off and on for the current visit only, also without writing the preference (§5.7 rule 7). Navigation keys keep working.
- Widgets are interactive as on Overview: tooltips, legend toggles, zoom, drill-down by the header arrow (`interactive` and `navigable` both on, §6.1).
- A draft with unsaved changes is **not** shown here. A slim notice below the page header says "This dashboard has an unsaved draft from 16:19 · Continue editing · Discard draft" (`info-bg`, 36 px, same shape as the connection banner).
- **Device layout from the dashboard's own width,** not from the window (container measurement; the Overview's window-based breakpoints are not reused). The measured value is the **logical width**: content width ÷ size scale (§6.3). ≥ 1024 px Desktop, 640–1023 px Tablet, < 640 px Mobile. To avoid flipping when a scrollbar appears, a change of device needs the width to pass the threshold by 16 px (hysteresis: Desktop → Tablet below 1008 px, Tablet → Desktop from 1024 px; the same at 640 px). Consequence to know: a 1024 px window leaves about 920 px next to the collapsed sidebar, so small laptops show the Tablet layout unless the dashboard hides the sidebar.
- **Newer saved version.** While a dashboard is shown in view or presentation mode the page polls `GET /api/dashboards/<id>/rev` every 30 s (a few bytes; no document). When the revision differs, the document is fetched and swapped without a flash (cross-fade `dur-3`). Tabs of the same browser additionally notify each other through a `BroadcastChannel` (works over plain HTTP), which makes the swap and the editor state "Changed elsewhere" (§11.5) immediate there.

---

## 5. Editor

Reference: `mockup/editor.html`.

### 5.1 Layout and dimensions

```
┌ STATUS BAR 48 (unchanged) ──────────────────────────────────────────────────────────────────────────────┐
├────┬ EDITOR TOOLBAR 48 ─────────────────────────────────────────────────────────────────────────────────┤
│ S  │ ‹ Name ★ │ Build|Design │ ↶ ↷ ⟲ │   Desktop · Tablet · Mobile │ Fit 69% ▾ │ ▦ │  SAVE STATE │ Discard │ Preview │ Present │ Save │ ⋯ │
│ I  ├──────────────┬──────────────────────────────────────────────────────────────┬──────────────────────┤
│ D  │ LIBRARY      │ ruler 20 (column numbers)                                    │ PROPERTIES           │
│ E  │ 288 px       │ ┌ stage (bg-0, padding 20 / 24) ───────────────────────────┐ │ 320 px               │
│ B  │ Widgets |    │ │  ┌ sheet = the dashboard, device width × zoom ─────────┐ │ │ header 56            │
│ A  │ Outline      │ │  │ section · grid · widgets                            │ │ │ frame strip          │
│ R  │ search       │ │  └─────────────────────────────────────────────────────┘ │ │ tabs                 │
│    │ chips        │ └──────────────────────────────────────────────────────────┘ │ sections (scroll)    │
│ 64 │ tiles        │ canvas footer 26 (device · columns · width · row · gap ·····)│ source footer 32     │
└────┴──────────────┴──────────────────────────────────────────────────────────────┴──────────────────────┘
```

| Element | Dimension |
|---|---|
| App sidebar | shown collapsed (64 px) while the editor is open, through the same non-persistent `sidebarOverride` as in §4: the stored preference is not written and is in effect again on leaving. `Ctrl+B` does nothing in the editor |
| Page header | replaced by the editor toolbar |
| Editor toolbar | height 48 px, `surface-1`, bottom hairline, padding 0 / 10 px, gap 8 px, groups separated by 1 × 20 px `line-2` |
| Library | width 288 px (18 rem), `surface-1`, right hairline. Collapsible to 0 with `L`; a 28 px edge button reopens it |
| Properties panel | width 320 px (20 rem), `surface-1`, left hairline. Collapsible with `I` |
| Canvas | remaining width, minimum 480 px, background `bg-0` (one step darker than the app, so the sheet reads as an object) |
| Ruler | 20 px, column numbers in mono 10 px `text-4`; the columns covered by the selection are `accent-bg` / `accent-text` |
| Sheet | the dashboard root. Displayed width = device width (§9.1) × editor zoom; radius 12 px; outline `line-2`; `--cc-shadow-dialog` at reduced strength (outline and shadow belong to the chrome layer, §5.4.4). Centred when narrower than the stage |
| Canvas footer | 26 px, 11 px `text-3`: device, columns, width, row height, gap · fold position · widget and section count · unavailable sources (hatched pill) · selection hint |

Library and properties are **never modal**, at any width from 640 px: as docked `<aside>` elements (≥ 1440 px), as overlay panels (1024–1439 px) and as tablet sheets (640–1023 px). In all three forms they are plain `<aside>` regions with an `aria-label`, carry no `role="dialog"`, trap no focus and have no scrim, so the canvas stays reachable by keyboard and all shortcuts keep working (G3). An overlay panel or sheet closes with its close button, with `L` / `I`, and with `Esc` (§5.7 rule 4). Only the **phone** full-screen sheets (< 640 px) are modal `Drawer`s.

**Adaptation of the editor to the window**

| Window width | Editor |
|---|---|
| ≥ 1440 px | three areas as above |
| 1024–1439 px | canvas full width; library and properties are non-modal overlay panels (same widths, `--cc-shadow-dialog`, z layer `drawer`) that slide over the canvas; the last used one stays open, a pin keeps both open. Toolbar labels of Preview/Present/Discard collapse to icons |
| 640–1023 px (tablet) | library is a non-modal bottom sheet (48 % height, tiles in a horizontal row per category), properties a non-modal right sheet 320 px. Touch rules: below |
| < 640 px (phone) | **Arrange view** instead of the free canvas: the mobile layout as a list. Per widget a row with grip (reorder), name, height preset `S · M · L`, device visibility switch and a `⋯` for properties (full-screen sheet). "Add widget" opens the library as a full-screen sheet. A notice at the top: "Free placement needs a larger screen. Order, height and visibility can be edited here." Desktop and tablet layouts cannot be changed from a phone and are therefore safe |
**Touch input (`pointer: coarse`), any width.** Two browser facts shape this: HTML5 drag-and-drop, which the grid library uses for drops from outside, is largely not delivered on touch screens; and a drag bound to the whole widget body would swallow the gesture that scrolls the canvas.

| Operation | With a coarse pointer |
|---|---|
| Add a widget | **tap** the library tile: the widget lands at the first free place of the selected section and the canvas scrolls there. Tiles are not draggable |
| Select | tap. A long press (500 ms) opens the context menu |
| Move | only by the **grip of the action bar** (44 px) of the selected widget. The widget body never starts a drag, so one-finger scrolling of the canvas always works |
| Resize | the handles of the selected widget, 44 px hit areas |
| Reorder across sections, group | action bar `⋯` › "Move to section ▸", or the Outline |

### 5.2 Toolbar

Left to right. Icon buttons are `IconButton` (28 px) with tooltip and key hint.

| Element | Specification |
|---|---|
| Back | `chevron-left`, "All dashboards" |
| Name | 14 px 600. Click turns it into a field (max 60 characters). The switcher is available from a `chevron-down` that appears on hover |
| Default | accent pill "Default" or a hollow `star` icon button "Set as default" |
| **Mode** | `Segmented`: **Build** (widgets, layout) · **Design** (dashboard style, §8) |
| Undo / Redo | `Ctrl+Z` / `Ctrl+Shift+Z` (`Ctrl+Y`). Disabled at 45 % with the reason in the tooltip. Tooltip names the step: "Undo: move ‘Traffic History’" |
| History | `history` icon, popover 320 px with two tabs: **This session** (the undo steps, newest first, click jumps there) and **Saved versions** (§11.4) |
| **Device switcher** | `Segmented` with icon and label: Desktop · Tablet · Mobile. Tablet and Mobile carry a small tag `AUTO` while derived, or a 6 px accent dot while customised (§9). A warn diamond replaces it when the device has layout problems (§9.4). `Shift+D` / `Shift+T` / `Shift+M` |
| Zoom | button "Fit · 69% ▾": Fit width (default), 50, 75, 100, 125 %. `Ctrl` + wheel zooms around the pointer (a non-passive `wheel` listener on the stage that calls `preventDefault()`; a trackpad pinch arrives the same way), `Z` toggles Fit ↔ 100 %. The Desktop entry also offers the preview widths 1280 · 1440 · 1920 · 2560 px ("large screen"). Mechanism and combination with the size scale: §6.3 |
| Grid overlay | `grid` toggle, `G`. Off: the grid appears only while dragging or resizing. On: always visible |
| **Range** | `Select` "Range · 24 h ▾" (1 h · 6 h · 24 h · 7 d · 30 d). It sets the dashboard's **default time range** (a saved property, one undo step), which every widget set to "Dashboard" uses (§6.4). Shown only when at least one such widget exists |
| **Save state** | fixed position and width (176 px), see §11.1. Two lines in instrument-bar style |
| Discard | tertiary, only enabled with unsaved changes |
| **Preview** | secondary, `eye`, key `V`. Hides every piece of editor chrome and both panels and keeps the device switcher. Widgets become **interactive but not navigable** (§6.1): tooltips, legend toggles and chart zoom work; the header arrow and every other drill-down are not rendered, because following one would leave the editor. The toolbar shrinks to a floating pill at the top centre: "Preview · Desktop ▾ · Range 24 h ▾ · Back to editing `V`". `Esc` also returns |
| **Present** | secondary, key `F`. Starts presentation mode with the **draft** so the result can be judged on the wall before saving; a tag "Draft" is part of the control pill then. It adds `&present=1` to the editor URL; the leave guard does not fire for this change (§11.5) and exiting presentation returns to the editor |
| **Save** | primary, `Ctrl+S`, disabled while there is nothing to save |
| `⋯` | Duplicate dashboard · Export JSON · Reset to template · Clear all widgets · Keyboard shortcuts · Delete dashboard … |

### 5.3 Widget library (left)

Two tabs (`Tabs`, 40 px): **Widgets** and **Outline**.

**Widgets**

- Search field (`SearchInput`, key `/`): matches name, category, keywords ("temp", "speed", "ram") and data source. Result count in the placeholder ("Search 51 widgets …").
- Category chips (`Chip`, wrap to at most 3 lines): All · System · GPU · Storage · Network · Geo & Security · Docker · Logs & Events · General, each with its count.
- Switch **"Available on this server only"** (default on).
- Body: categories as groups with a `label-micro` heading and a count ("2 of 5"). Tiles in two columns, gap 8 px.

| Tile part | Specification |
|---|---|
| Tile | `Inset` (`surface-2`, inner line `line-1`, radius 7 px), padding 8 px, cursor grab |
| Glyph | 44 px high, `bg-2`, a 64 × 28 px line glyph of the default variant (stat, gauge, line, bars, list, matrix, map, text) in the accent. Deliberately a glyph and not live data, so that 51 tiles do not open 51 data subscriptions |
| Name | 12 px `text-1`; below it the default size in mono 10 px (`3 × 2`) or a limitation in 10 px `text-3` ("integrated GPU only", "= CPU package", "counters only") |
| Marker | "on canvas" tag (accent, 10 px) when at least one instance exists; widgets can be placed several times |
| Hover / focus | border `line-3`; after 400 ms a **live preview popover** opens to the right of the library (320 px, `--cc-shadow-popover`): the real widget rendered at its default size with live data, one sentence of description, default and minimum size, the data source with its state, and the available variants as small chips. The popover itself is app chrome; the widget inside it sits in its own **themed root** carrying the dashboard's design (§6.2), because the popover is portalled outside the dashboard. Not shown with a coarse pointer |
| Add | drag onto the canvas (fine pointer), **or** click / tap / `Enter`: the widget lands in the selected section (otherwise the last one) at the first free place, the canvas scrolls there and the outline flashes once |

**Availability in the library.** Each widget type resolves to one of five states through the availability resolver of §6.5:

| State | In the library | On the canvas |
|---|---|---|
| **Checking** (source list or first payload still pending) | normal tile; the category count reads "… of 5"; nothing is hatched yet | skeleton (DS §6.20), never the unavailable block |
| **Available** | normal tile | normal widget |
| **Limited** (a substitute or a partial source) | normal tile, limitation as the second line | widget works; the limitation is shown as an `off` pill or as a footer sentence (DS §6.20 "Limited source", "Substitute value") |
| **Not available on this server** (the source is known to the app but missing here) | with the switch on: collected in a collapsed, hatched row "Not available on this server · 2" at the end of its category. Expanding shows the tiles: hatched glyph in `text-4`, second line "No data source". Hover popover shows the reason and "Instead" instead of a live preview | the widget shows the unavailable state (§7.2). It can still be placed on purpose, for example for a dashboard that will be exported to another server |
| **Not collected** (the Command Center has no collector for this value on any server) | as "Not available", second line "Not collected yet" | the unavailable state with the reason "not collected" (§7.2) |

With the switch off, unavailable tiles sit in their normal place, still hatched. The count next to a category always reads "available of total". This reconciles the two requirements "offer only what has data" and "keep the complete catalogue visible": by default only usable widgets are offered, and the rest is one click away and honest about its state.

**Outline**

A tree of the dashboard: sections › groups › widgets, 30 px rows with type icon and title. It is the precise way to select, the only way to reach hidden widgets, and the keyboard alternative to dragging.

- Click selects (with `Ctrl`/`Shift` for multi-selection); the canvas scrolls to the selection.
- Drag a row to reorder within a section or move to another section or group.
- Per row on hover: device visibility (`eye` / `eye-off`), lock, `⋯`.
- Rows of widgets hidden on the current device are `text-3` with `eye-off`; rows of unavailable widgets carry `circle-slash`.

**Library empty state** (search without hits): "No widget matches ‘<query>’" · "Clear search". If hits exist only among unavailable widgets: "1 match is not available on this server" with a link that switches the filter off.

### 5.4 Canvas

#### 5.4.1 Grid

The sheet contains the sections one below the other. Each section has its own grid with the same metrics.

| Parameter | Value |
|---|---|
| Columns | per device: Desktop 12 (choices 8 · 12 · 16 · 24), Tablet 8 (6 · 8), Mobile 4 (2 · 4) |
| Row height | `--cc-grid-row` (56 px, compact 48 px), recomputed from the root font size |
| Gap | dashboard setting "widget spacing", default `--cc-gap` (12 px), range 0–32 px in steps of 4 |
| Packing | "Auto-arrange" on (default): widgets float up (vertical compaction). Off: free placement, no overlap, empty cells stay empty. **[verify]** free placement relies on the grid library's compactor `getCompactor(null, false, true)`, which is inferred from its type comments. Fallback if it does not behave so: a small own compactor that only rejects overlaps |
| Sheet padding | dashboard setting "outer spacing", default `--cc-page-pad` (20 px) |

**Width scaling rule.** Widget sizes in §7 are given for the 12-column desktop grid. For another column count both the width and the **minimum** scale, so a widget's minimum keeps its physical width:

```
min' = min(columns, ceil(min × columns / 12))
w'   = clamp(round(w × columns / 12), min', columns)
```

Example: Global Traffic Map, minimum 5 of 12, has minimum 10 of 24, 7 of 16, 4 of 8 and 2 of 4. Heights never scale. The same rule is used for a column change (§8.6), for Tablet Auto (§9.2), for the check "below minimum" (§9.4), for the resize of a group (§5.5), and it converts between any two column counts by going through 12.

**Grid library facts this design depends on** (`react-grid-layout` v3)

- Each section is its own `GridLayout`. Every section grid and every group grid gets `positionStrategy={createScaledStrategy(z)}` with the current display factor `z` of §6.3, so pointer distances are converted correctly while the sheet is scaled. Coordinates of a drop from the library are divided by `z` as well.
- **Dragging between sections** uses the library's `GridTransferProvider` / `transferConfig`, which v3.1 exports and this code base has not used so far, together with the scaled strategy and the library drop (`dropConfig`). **[verify]** this combination. Fallback if it misbehaves: dragging stays inside one section; moving to another section is done with action bar `⋯` › "Move to section ▸", with `Ctrl+X` / `Ctrl+V`, or by dragging the row in the Outline. The rest of this document holds unchanged with the fallback.
- The library has no group concept; groups are modelled as described in §5.5.

**Grid overlay** (while dragging or resizing, or pinned with `G`):

- Column bands: the 12 columns as fills in the accent at 3.5 % opacity; the gaps stay clear. Row lines: 1 px `line-1` at every row boundary.
- The ruler highlights the columns of the dragged or selected widget.
- The overlay fades in over `dur-2` and never appears in Preview, View or Presentation.

#### 5.4.2 States and feedback

| State | Appearance |
|---|---|
| **Rest** | the real widget, no chrome. Content does not react to clicks (drill-down, legend, zoom are inert); live data keeps flowing; cursor `default` over content |
| **Hover** | 1 px outline `line-3` with 2 px offset; a type tag at the top right outside the widget (`surface-3`, 11 px, "Network Throughput"); cursor `grab` |
| **Selected** | 1.5 px outline in the accent with 2 px offset plus `--cc-glow-accent`; **8 handles** (corners and edge centres, 9 px squares, `surface-1` with a 1.5 px accent border); a **size tag** below the bottom right corner (accent surface, mono 11 px, "7 × 5"); the **action bar** above the top right corner |
| **Action bar** | `surface-3`, `--cc-shadow-popover`, radius 7 px, 30 px high: widget name (12 px `accent-text`, hairline to the right) · Move (grip, also the keyboard drag handle) · Duplicate · Visible on (device toggles in a small popover) · `⋯` (Copy style, Paste style, Move to section ▸, Group / Ungroup, Lock position, Bring into view on other devices) · Remove (`crit-text`). If the widget touches the top of the stage the bar flips below it |
| **Multi-selected** | every member: 1.5 px accent outline, no handles. Around all of them a dashed 1 px `line-accent` bounding box with a count tag "3 selected" and one shared action bar (Duplicate · Group · Align top / left · Same height · Same width · Remove). The properties panel shows the shared settings (§5.6.6) |
| **Marquee** | dragging on empty canvas draws a rectangle (`accent-bg`, border `line-accent`); widgets it touches are selected live |
| **Dragging** | the widget lifts (`--cc-shadow-raised`, scale 1.02, opacity 0.92) and follows the pointer freely. The lift is applied to an **inner wrapper** of the grid item, because the grid library positions the item itself with `transform: translate`. Its origin cell keeps a 1 px dashed `line-2` ghost. The **drop target** is a block at the snapped cell (`accent-bg`, 1.5 px dashed `line-accent`, same radius as widgets) with a position tag "col 6 · row 3". Other widgets give way in `dur-2`. The stage auto-scrolls within 48 px of its edges |
| **Dragging from the library** (fine pointer only) | the tile leaves a 40 % ghost in the library; the pointer carries a compact card (glyph + name, 160 px). Over the sheet it becomes the drop-target block at the widget's default size. The section under the pointer gets an inner 1 px `line-accent` and, between sections, an insertion line (2 px accent) with "New section" |
| **Smart guides** | while moving or resizing, 1 px accent lines appear where an edge lines up with the edge of another widget in the section, with a 4 px end cap. They are hints; snapping is always to the grid |
| **Resizing** | the handle in use fills with the accent; the size tag follows and updates live; the overlay shows. At the minimum size the edge stops, the tag turns `warn-bg` / `warn-text` and reads "min 3 × 2" for 1.2 s. At the grid edge the same with "12 columns max" |
| **Invalid drop** (free placement without room, locked target) | the drop-target block turns `crit-bg` with `crit-line` and the icon `ban`; tag "No room here". Releasing returns the widget to its origin in `dur-3` |
| **Locked** | a `lock` tag at the top left when selected or hovered; no handles; dragging is refused: the lock tag flashes once in `accent-bg` (no movement) |
| **Hidden on this device** | not rendered on the canvas. The canvas footer says "2 hidden on Mobile"; the Outline lists them; "Show hidden as outlines" in the footer menu draws them as empty dashed `line-2` frames with `eye-off` and the name (never hatched: hatching means "no data") |
| **Just added / duplicated / pasted** | the outline flashes once in the accent (600 ms) |
| **Dropped** | the widget settles in `dur-2`, no bounce |

**Empty states of the canvas**

| Situation | Appearance |
|---|---|
| New blank dashboard | the sheet shows the grid overlay permanently and one centred block: icon `layout-template`, "Drag a widget here", "or press `/` and pick one from the library", below it three quick buttons "CPU Usage", "Network Throughput", "Clock" and the link "Start from a template instead" |
| Empty section | a 2-row-high dashed `line-2` zone: "Empty section · drop a widget here". In View and Presentation an empty section is not rendered |
| All widgets hidden on this device | "Nothing is visible on Mobile" · button "Show all on Mobile" |

#### 5.4.3 The chrome layer

Everything in §5.4.2 that is editor feedback is drawn on one **chrome layer**, not inside the dashboard:

- The stage (the scrolling area) has two children: the **sheet** (themed, scaled, §6.2 and §6.3) and the **chrome layer**, an absolutely positioned sibling of the same scroll size. The chrome layer is outside the element that carries the dashboard theme and outside the element that is scaled. It therefore uses app tokens and stays at 100 % size at every zoom level: an 11 px tag is 11 px at 55 % zoom.
- Drawn on the chrome layer: hover and selection outlines, handles, size tag, type tag, action bar, lock tag, multi-selection box, marquee, drop-target block and its tag, origin ghost, smart guides, grid overlay and ruler highlight, section insertion line, the editor additions of section headers (grip, widget count, `⋯`), outline flashes, the sheet's outline and shadow.
- Positions come from **measured rectangles**: `getBoundingClientRect()` of the widget wrappers relative to the stage, re-measured on layout change, zoom change, stage resize (`ResizeObserver`) and during a drag on every animation frame. The layer scrolls with the stage, so scrolling needs no re-measure.
- The grid library's own placeholder is made invisible; the drop-target block is drawn from its measured rectangle. The library's resize handles stay in the grid item as **invisible hit areas** sized `24px ÷ z` (44 px ÷ z for coarse pointers), so their hit size is constant on screen; the visible handles are drawn on the chrome layer.
- The chrome layer ignores pointer events except on the action bar, the tags that are buttons and the section additions.
- Things that are **content placeholders** and not feedback stay inside the sheet and use the dashboard's tokens: the empty-canvas block, the empty-section zone, the Spacer frame, "hidden as outlines" frames and the unknown-widget placeholder.
#### 5.4.4 Canvas operations

| Operation | Pointer | Keyboard |
|---|---|---|
| Select | click · `Ctrl`/`Shift` + click adds or removes · marquee | `Tab` / `Shift+Tab` through widgets in reading order while focus is inside the canvas; at the last (first) widget `Tab` (`Shift+Tab`) leaves the canvas to the next region, so the canvas is never a keyboard trap · `Ctrl+A` all in the section (again: all) |
| Move | drag the body or the grip | arrow keys move by one cell. Precise mode: `Space` grabs, arrows move, `Space` drops, `Esc` cancels (announced, §13) |
| Resize | drag a handle | `Shift` + arrows by one cell |
| Duplicate | action bar | `Ctrl+D` (lands to the right if there is room, otherwise below). Duplicates get new ids (§2.3). There is no `Alt` + drag: the grid library offers no hook for it |
| Copy / cut / paste | – | `Ctrl+C` / `Ctrl+X` / `Ctrl+V`, also between dashboards in the same tab. Internal clipboard, not the system clipboard (not available without HTTPS, G2). Pasted items get new ids |
| Copy / paste style | action bar `⋯` | `Ctrl+Alt+C` / `Ctrl+Alt+V` (Appearance and Visualization only) |
| Remove | action bar | `Del` / `Backspace`. No confirmation; toast "Removed ‘Traffic History’ · Undo" |
| Group / ungroup | multi-selection bar | `Ctrl+G` / `Ctrl+Shift+G` |
| Open properties | click (panel follows the selection) | `Enter` moves focus into the panel; `Esc` returns to the widget |
| Deselect | click on empty canvas | `Esc` |
| Context menu | right click | `Shift+F10`: the same entries as the action bar `⋯` |

### 5.5 Sections and groups

**Section** – a full-width band with its own grid. Use: structure ("Network", "Hardware and workloads"), spacing, collapsing.

| Part | Specification |
|---|---|
| Header (optional) | 28 px. A 3 × 14 px marker in the dashboard accent, title 13 px 600 `text-1`, a 1 px rule `line-2` filling the rest, and (if "collapsible" is on) a `chevron-down` at the right. Styles: *Rule* (default), *Plain* (no rule), *Hidden* (no header; the first section of a new dashboard) |
| In the editor | additionally a grip at the left (drag to reorder sections; other sections shift in `dur-2`), "n widgets" in 11 px `text-3`, and on hover `⋯` (Rename, Add section above / below, Duplicate section, Collapse by default, Delete section …). The title is edited in place by double click |
| Spacing | dashboard setting "section spacing" (default 20 px above a header, 10 px below) |
| Collapsed | only the header; chevron rotated; "6 widgets hidden" in `text-3`. The state is per viewer and not part of the saved design unless "Collapse by default" is set |
| Properties (section selected) | title, header style, collapsible, collapse by default, background (none / panel / custom colour, then the section gets `--cc-panel-pad` padding and the dashboard radius), visibility per device |
| Delete | a section with widgets asks inline in its header: "Delete section and its 6 widgets? · Delete · Keep widgets (move up) · Cancel". No modal |
| Adding | "Add section" button below the last section; or drop a widget on the insertion line between sections |

**Group** – several widgets of one section that belong together and move as one.

*Model.* The grid library moves only the dragged item and has no group concept. A group is therefore **one grid item of the section that contains a nested grid**:

| Aspect | Rule |
|---|---|
| In the section | the group is a single item with `x, y, w, h` per device, like a widget. Moving, duplicating, hiding per device and removing it are single-item operations, so the group moves as one by construction |
| Inside | a nested `GridLayout` with `columns = the group's w`, the same gap and the same row height as the section, so member cells line up with the section's cells. Member positions are **relative to the group** and stored per device. **[verify]** a nested grid inside a grid item: dragging a member must not start a drag of the group. Fallback: members are arranged through the Outline and the properties panel only; the group still moves as one item |
| Creating (`Ctrl+G`) | the bounding box of the selection becomes the group item; members keep their absolute cells. Widgets of the section that lie inside the bounding box without being selected are pushed below the group (one undo step, named "Group 3 widgets") |
| Ungrouping | members return to the section at their absolute cells; compaction applies |
| Resizing the group | width: member `x` and `w` are scaled with the width scaling rule of §5.4.1 (from the old to the new `w` as column counts), so no member falls below its minimum; the group's own minimum width is the widest member minimum. Height: members keep their heights; the group cannot become lower than its content |
| Minimum / maximum | at least 2 members; groups do not nest; a group cannot be dragged into another group |
| Mobile Auto | the group is full width and its members stack inside it in reading order |
| Membership | changed with "Group / Ungroup", action bar `⋯` › "Move to group ▸ / Remove from group", or the Outline. Dragging a member across the group border is not offered |

*Appearance and interaction.*

- Shown with an **owner bracket** across the top of the group item: an 11 px label in `text-3` above a 1 px line in the dashboard accent. The label ("GPU") is optional and edited in place; without a label only the line shows. The bracket takes 20 px at the top of the group item; the nested grid uses the remaining height (its rows are that much lower, which the size-adaptive widgets absorb). With the bracket switched off the nested grid uses the full height.
- Click selects the group (one outline, handles on the group item). **Double click or `Enter` enters the group**: the nested grid becomes editable (select, move and resize a single member), the rest of the canvas dims to 60 %, `Esc` leaves.
- The properties panel offers the label, bracket on/off, bracket colour, device visibility and the shared Appearance settings of the members.
- In the Outline a group is a collapsible node.

### 5.6 Properties panel (right)

The panel always describes the current selection. It never opens a dialog.

| Selection | Panel content |
|---|---|
| nothing (Build mode) | **Dashboard**: name, description, default switch, auto-arrange, columns and spacing shortcuts, counts, link "Open Design mode" |
| nothing (Design mode) | dashboard design (§8) |
| one widget | header · frame strip · tabs General / Appearance / Data / Visualization · source footer |
| several widgets | shared settings, "Mixed" values (§5.6.6) |
| section / group | see §5.5 |

#### 5.6.1 Anatomy for a widget

```
┌─────────────────────────────────────────┐
│ [▣] Traffic History               [⟲]   │ header 56: icon tile 32 (accent-bg), type name 13/600,
│     Network · section "Network"         │   location 11 text-3, "Reset widget to defaults"
├─────────────────────────────────────────┤
│ [X 1] [Y 1] [W 7] [H 5]                 │ frame strip: four steppers, values for the current device
│ Visible on              [▭][▯][▫]       │ device visibility, icon segments (multi-toggle)
├─────────────────────────────────────────┤
│ [General|Appearance|Data|Visualization] │ Segmented, full width. Tabs without content are omitted
├─────────────────────────────────────────┤
│ CHART                                   │ PropSection: label-micro heading, collapsible
│ Type        [Mirrored|Stacked|Lines]    │ PropRow: label 104 px · control right-aligned
│ • Line thickness  ───●────── 1.75 px    │ • = differs from the default; click resets this row
│ …                                       │
├─────────────────────────────────────────┤
│ ● Source: network interfaces · active · 2 s │ source footer 32, bg-1
└─────────────────────────────────────────┘
```

- Rows are 26 px controls on a 104 px label column, row gap 10 px, section padding 12 / 16 / 14 px, sections separated by `line-1`.
- Every change applies **immediately** to the canvas (no Apply button). Continuous controls (slider, colour drag, typing) update live and collapse into one undo step (§11.2).
- **Modified marker:** a 5 px accent dot before the label of every setting that differs from the widget default or the theme. Clicking the dot (tooltip "Reset to default") resets that one setting.
- **Per-device values:** X, Y, W, H and visibility belong to the device selected in the toolbar. All other settings apply to every device.
- **Source footer:** status dot in its shape (DS §2.3), source name, state word, interval. For an unavailable source: hatched, with the reason; for an error: `crit-text` with "Retry".
- Collapsed and scroll states of the panel are remembered per widget type.

#### 5.6.2 Controls

New primitives for `components/ui`. All use tokens only, are 26 px high inside the panel, have a visible focus ring and full keyboard operation.

| Control | Specification | Keyboard |
|---|---|---|
| **Segmented** (existing) | for 2–4 exclusive options; full-width variant in the panel. Anything with more options is a `Select` (time range, rotation interval) | arrows |
| **Toggle** (existing) | for on/off, right-aligned | `Space` |
| **Slider** | track 4 px, radius 999, `bg-2` with inner line `line-1`; fill accent; thumb 14 px circle, `surface-3`, 1.5 px accent ring, `--cc-shadow-raised`. The value stands right of the track in mono 12 px `text-1` (fixed width in `ch`) and is itself editable on click. Optional tick marks 1 × 6 px `line-3` for defaults | arrows = step, `Shift` + arrows = ×10, `Home` / `End` |
| **Stepper** | number field with a leading letter or unit cell (`X`, `W`) or trailing `−` / `+` cells; `bg-2`, border `line-2`, radius 5 px, mono 12 px. Dragging horizontally on the letter cell scrubs the value | arrows = ±1, `Shift` = ±10, typing replaces |
| **Colour field** | 26 px button: swatch 18 px (radius 5, inner light line) + name of the colour role ("Primary") or the hex value in mono + `chevron-down`. Opens the colour popover (below) | `Enter` opens |
| **Select** | custom listbox popover, never a native select: 26 px button with value and chevron; list rows 30 px with a check at the active row; type-ahead; at most 8 rows, then scroll | arrows, type-ahead, `Enter` |
| **Font select** | Select whose rows are set in their own face. Choices: Theme default · Geist (sans) · Geist Mono · System UI · System serif · System monospace. Only self-hosted and system fonts exist; fonts cannot be loaded from the web (CSP) | as Select |
| **Icon picker** | button with the current icon; popover 264 px with search and a 7-column grid of a curated lucide subset (about 120 icons), first entry "None" | arrows in the grid |
| **Spacing control** | four steppers in a cross arrangement with a link toggle in the centre (linked: one value for all sides) | – |
| **Text field / text area** | `cc-input` look (`bg-2`, border `line-2`, radius 5), counter "42 / 500" at the bottom right from 80 % of the limit | – |
| **Threshold pair** | two steppers "Warning" / "Critical" with a 6 px preview bar that shows both ticks; "Use alert rule" resets to the app's rule values | – |
| **Multi-select** | Select with check rows and chips for the selection; "Auto" as the first choice where the widget can pick itself (top N) | – |

**Colour popover** (248 px, `surface-3`, `--cc-shadow-popover`, radius 10 px, see mockup):

1. **Theme colours** ("follow the theme"): swatches for the roles Primary, Secondary, Accent, Text, and the series colours 3–10. Choosing one stores a *reference*: the colour changes when the theme changes.
2. **Custom** ("fixed, ignores the theme"): saturation/value square 96 px, hue slider, hex field (mono) and opacity field. Accepts `#rgb`, `#rrggbb` and `rgb()`; anything else is rejected inline ("Use a hex value such as #4FD8EB"). The field shows the current value and has no placeholder. The example value exists only inside that translated sentence; a quoted hex literal anywhere else in `.ts` / `.tsx` fails the repository check (§16.3).
3. **Recent**: the last 8 custom colours of this dashboard.
4. Footer: a **contrast pill** when the colour is used for text or data on a known background ("Contrast 11.2 : 1" ok; below 4.5 : 1 for text or 3 : 1 for chart marks: warn pill "Low contrast 2.8 : 1" with one sentence). It warns and never blocks. Right: "Reset to theme".

Status colours (ok, warn, crit, info) are not offered as swatches and cannot be assigned to decoration.

The colour popover, `Select` lists, the icon picker and menus are built on one non-modal `Popover` primitive. A popover registers itself as "popover open" (for §5.7 rule 4) but **not** as a modal, whatever ARIA role it carries.

#### 5.6.3 Tab "General"

| Setting | Control | Notes |
|---|---|---|
| Title | text field | Three stored states: **unset** (default) renders the translated type name `t(typeName)` and follows a language switch; **text** is what the user typed and is never translated; **empty** = no title. The field shows the type name as its placeholder while unset. The same applies to section titles created by a template: they are translated once at creation and are user data afterwards |
| Description | text field, 140 characters | shown as the meta text in the header; if the header is hidden, as a tooltip |
| Header | Segmented: Shown · Compact · Hidden | Compact = 32 px header; Hidden removes header, live dot moves into the content corner |
| Link target | Select: Default area · None · another dashboard | what the header arrow opens in **view mode**. The arrow is not rendered in the editor, in Preview and in presentation (§6.1) |
| Visible on | device toggles (also in the frame strip) | |
| Position, size | X, Y, W, H steppers (frame strip) | clamped to grid and minimum size |
| Lock position | Toggle | |

#### 5.6.4 Tab "Appearance"

Every value defaults to **Theme** and then follows the dashboard design.

| Group | Settings |
|---|---|
| Surface | Background (Theme panel · Transparent · Custom colour) · Opacity slider 20–100 % (of the surface only; content is never dimmed; without an own value it shows the dashboard's Widget opacity, §8.5, with the help "Follows the dashboard: 70 %" and a tick at that value; for a group member whose group sets an opacity the inherited value is the group's, "Follows the group: 40 %"; setting exactly the inherited value stores no own value; disabled for Transparent) · Border colour · Border width (0 · 1 · 2 px) · Radius slider 0–24 px · Shadow (Theme · None · Soft · Raised) |
| Spacing | Padding (Theme · Compact · Comfortable · Custom with the spacing control, 0–32 px) |
| Text | Text colour (primary text of the widget) · Font (font select) · Value size (S · M · L · XL, maps to `text-xl` / `2xl` / `3xl` / `4xl`) · Title style (Micro label · Sentence case) |
| Identity | Icon (icon picker, shown before the title) · Accent colour (live mark, bars, main series when the series colour is "Theme") |

Not customisable by design: hatching, status colours, the live mark's existence on live widgets, the focus ring.

#### 5.6.5 Tabs "Data" and "Visualization"

Shown only for widgets that have such settings; the exact lists per widget are in §7. Common controls:

| Tab | Setting | Control and values |
|---|---|---|
| Data | Source | Select or multi-select of instances (interface, disk, container, sensor, service). "Auto" where sensible (main interface, top N). Instances that no longer exist are listed as "<name> · missing" in `warn-text` |
| | Time range | `Select`: Dashboard · and the ranges this widget supports (§6.4; at most 1 h · 6 h · 24 h · 7 d · 30 d). "Dashboard" follows the dashboard's range. Ranges the source cannot deliver are not listed |
| | Update interval | Select: Live (as delivered, e.g. 2 s) · 5 s · 10 s · 30 s · 1 min. It throttles how often the widget redraws; it never polls faster than the source delivers. Help text states the source interval |
| | Format | Select per quantity (e.g. Percent · Absolute; Rate · Volume) |
| | Unit | Select: Auto · the units valid for the quantity (bit/s family or byte/s family; °C · °F; GB · GiB label) |
| | Decimals | Segmented: Auto · 0 · 1 · 2. "Auto" follows DS §3.4 |
| Visualization | Chart type / variant | Segmented with up to 4 choices, otherwise Select with a glyph per row |
| | Line thickness | Slider 1–4 px, step 0.25 |
| | Fill area · Smooth lines · Grid lines · Animate updates | Toggles |
| | Legend | Segmented: Off · Header · Below |
| | Colours | one colour field per series; "Theme" by default. Fixed meanings stay the default (download = Primary / series 1, upload = Secondary / series 2) |
| | Y scale | Segmented Auto · Fixed, then min / max steppers |
| | Thresholds | threshold pair; drawn as dashed lines (charts) or ticks (bars, gauges) |

#### 5.6.6 Multi-selection

Header: "3 widgets" and the types as chips. The frame strip shows shared values; differing ones read `–` and typing sets all. Only tabs and settings common to all selected widgets appear. A differing value shows the placeholder **"Mixed"** in `text-3`; changing it applies to all. An "Arrange" section offers Align (top, left), Same width, Same height, Distribute in a row.

### 5.7 Keyboard model

Constraint (G3): the shell (`Layout.tsx`) handles unmodified keys in the bubble phase on `window` (`1`–`9`, `0`, `A`, `S`, `,`, `P`, `T`, `F`, `?`, `Esc`). It lowercases `e.key`, so `Shift+T` reaches it as `t`. It handles `Ctrl+B` before every other check and stores the sidebar preference.

**One hook, four scopes.** `useDashboardKeys(scope)` registers one capture-phase `keydown` listener on `window` while its screen is mounted. Scopes: *management*, *view*, *editor*, *presentation*.

Rules:

1. **Bail out first.** The handler returns without doing anything when
   - a **modal** is open: `isModalOpen()`, a new export of `components/ui/overlay.tsx` that is true while a `Dialog`, `ConfirmDialog`, modal `Drawer`, the help dialog or the command palette is mounted. The check is this registry, **not** a `[role="dialog"]` query, because the non-modal popovers of this feature may carry that role. Without this rule the capture listener would run before the dialog's own `Esc` handling, keep a dialog open and delete widgets behind it;
   - the event target is an input, textarea, select or contenteditable element. Fields handle their own keys, including `Esc` (cancel a rename, return from the panel to the widget). The only exception is `Ctrl+S` in the editor, which saves from anywhere;
   - `event.isComposing` is true;
   - the event has `Ctrl+Alt` and `getModifierState('AltGraph')` is true (AltGr on German and other layouts must type its character).
2. **Consume what is handled.** For every key of its scope the handler calls `stopPropagation()`, and `preventDefault()` where the browser has a default (`Ctrl+S`, `Ctrl+D`, `Ctrl+A`, `Ctrl+G`, `Space` and `Enter` on a focused button when the key is a canvas or presentation command, arrow keys, `Tab` inside the canvas, `/`).
3. **Suppress the shell where it would do harm.** In the scopes *editor* and *presentation* the handler also consumes the shell's keys that it does not use itself: digits, `0`, `A`, `S`, `,`, `P`, `T`, `F`, `?` in presentation, and the lowercase-equal shifted letters. So a stray digit cannot leave the editor, `Shift+T` (device Tablet) cannot toggle the app theme, and `P` cannot pause a wall display. In *editor*, `Ctrl+K` and `?` keep working (the help dialog gains a section "Dashboard editor"). In *management* and *view* everything not listed for the scope passes through to the shell.
4. **`Esc` closes the innermost thing and never leaves the editor:** popover → overlay panel or sheet (1024–1439 px, tablet) → keyboard drag → entered group → version preview → selection → nothing. In Preview, `Esc` returns to editing.
5. `Ctrl+Z` / `Ctrl+Y` are never intercepted while a text field has focus (native undo of the field applies).
6. Browser zoom keys (`Ctrl` `+` / `-` / `0`) are left alone.
7. **`Ctrl+B`.** `Layout.tsx` checks the non-persistent `sidebarOverride` (§4) before its own handling. While an override is set, `Ctrl+B` toggles the override for the current visit and writes no preference; in the editor it is consumed and does nothing. Without an override the shell behaves as today.

| Key | Scope | Action |
|---|---|---|
| `D` | whole app (shell) | open Custom Dashboard |
| Arrows · `Enter` · `E` · `F` · `F2` · `Del` · `Shift+F10` | management, focus on a card | move focus · open · edit · present · rename · delete confirmation · card menu |
| `E` | view | edit |
| `F` | view, editor | present. `F` keeps its app-wide meaning "big-screen mode"; on Custom Dashboard pages it starts presentation mode instead of kiosk |
| `Esc` · `←` `→` · `Space` · `1`–`9` | presentation | exit (in-window, §10.1) · previous / next · pause / resume rotation · jump to that dashboard of the rotation. With "Fit width", `↑` `↓` `PageUp` `PageDown` scroll |
| `V` | editor | preview on / off |
| `G` · `L` · `I` | editor | grid overlay · library · properties panel |
| `Z` | editor | zoom Fit ↔ 100 % |
| `Shift+D` · `Shift+T` · `Shift+M` | editor | device Desktop · Tablet · Mobile |
| `/` | editor | focus the library search |
| `Tab` · `Shift+Tab` | editor, focus inside the canvas | next · previous widget in reading order; leaves the canvas at the ends. `F6` / `Shift+F6` cycle toolbar → library → canvas → properties |
| Arrows · `Shift` + arrows | editor, a widget selected | move · resize by one cell |
| `Space` | editor, a widget selected | grab / drop (precise keyboard drag) |
| `Enter` | editor, a widget or group selected | properties of the selection · enter the group |
| `Del` · `Backspace` | editor | remove |
| `Ctrl+D` · `Ctrl+C` · `Ctrl+X` · `Ctrl+V` | editor | duplicate · copy · cut · paste |
| `Ctrl+Alt+C` · `Ctrl+Alt+V` | editor | copy · paste style |
| `Ctrl+A` | editor | select all |
| `Ctrl+G` · `Ctrl+Shift+G` | editor | group · ungroup |
| `Ctrl+Z` · `Ctrl+Shift+Z` / `Ctrl+Y` | editor | undo · redo |
| `Ctrl+S` | editor | save |
| `Esc` | editor | innermost first (rule 4) |

---

## 6. Rendering rules shared by editor, view and presentation

### 6.1 One renderer, two behaviour flags

- One component renders a dashboard everywhere (`DashboardRenderer`): editor canvas, Preview, view mode, presentation, version preview. The library hover preview renders a single widget through the same widget frame. Editor chrome is a separate layer outside it (§5.4.3).
- Widgets render inside the existing `Panel` / `KpiTile` frames and adapt by container query to their own size (DS §8.2). General and Appearance settings reach the frame through a **frame context** (§16.2) and CSS custom properties on the widget wrapper (colours, radius, padding, shadow).
- Today's single `editing` flag of the widgets is split into two, because Preview and presentation need the combination "works, but goes nowhere":

| Flag | Meaning when off |
|---|---|
| `interactive` | content ignores the pointer: no tooltips, legend toggles, chart zoom, row hover classes, sorting |
| `navigable` | nothing leaves the page: the header arrow is not rendered, rows and marks are not links, "Link target" has no effect |

| Where | `interactive` | `navigable` |
|---|---|---|
| Editor canvas (Build and Design) | off | off |
| Preview | on | off |
| View mode | on | on |
| Presentation | on | off |
| Library hover preview, version preview | off | off |

- The six no-data states of DS §6.20 apply unchanged to every widget, including skeletons on first load (never sample values, never spinners).
- A user-entered string (titles, text, labels, names) is always rendered as text and escaped before it reaches a chart tooltip. No user input is ever interpreted as HTML (G10).
- **Tooltips.** Chart tooltips are rendered by the chart inside the dashboard and follow the dashboard theme. The app's `Tip` component is portalled to `document.body` and would show the app theme; inside a dashboard `Tip` therefore renders into a portal container that is a child of the dashboard root. Rule: **everything that explains dashboard content follows the dashboard; everything that belongs to the editor follows the app.**

### 6.2 Theme scope

How the theme of §8.2 reaches every pixel:

1. **Base set on a subtree.** The dashboard root carries `data-theme="dark"` or `"light"` (the preset's base). For this to work the dark token set must be selectable on an element: in `tokens.css` the dark block's selector changes from `:root` to `:root, [data-theme="dark"]`. No token is added or changed. Rules elsewhere that are written as `html[data-theme=…]` keep referring to the app theme.
2. **Role values on the root.** The root's inline style sets the role tokens and every derived token of §8.2 as concrete values.
3. **Alias tokens are re-declared.** Tokens that `tokens.css` defines through other tokens are resolved where they are declared (`:root`) and inherited as finished values; overriding `--cc-series-1` on the dashboard root would not recolour `--cc-map-http`. A rule `.cd-root { … }` in the feature's style sheet re-declares them with their original expressions so they resolve again inside the dashboard: `--cc-map-http`, `--cc-map-direct`, `--cc-map-outbound`, `--cc-shadow-popover`, `--cc-shadow-dialog`, `--cc-focus-ring`. When `tokens.css` gains another alias token, it is added to this rule (a unit test compares the two lists).
4. **Scoped chart theme.** `chartTheme()` reads `getComputedStyle(document.documentElement)` and caches app-wide; `seriesColor('var(--x)')` and numeric Sparkline colours resolve against `<html>` too. Unchanged, every canvas-drawn element (ECharts charts, sparklines, the world map, stacked bars) would ignore the dashboard theme. Required change:
   - `ChartThemeProvider` resolves the chart theme with `getComputedStyle(hostElement)` of **its own host element** and provides it through context. `useChartTheme()` replaces direct calls of `chartTheme()`; `seriesColor(value, theme)` and `Sparkline` take their colours from the same context.
   - The app root has a default provider (host `<html>`, keyed by the app's `data-theme`), so behaviour outside dashboards is unchanged.
   - Every dashboard root has a provider keyed by the dashboard's **design revision**. A widget with its own Appearance colours gets a nested provider on its wrapper, keyed by design revision and widget revision, so per-widget overrides are picked up too.
   - The design revision increases **once per committed change** (pointer released, or 300 ms without input), not on every slider tick. While a slider or colour is dragged, DOM-rendered parts follow instantly through CSS; canvas-drawn parts follow on commit.
   - Because the theme is read per host, two differently themed dashboards can be mounted at once (rotation pre-mount, §10.2; version preview).
5. **Widgets stay unaware.** With 1–4 in place no widget needs to know the dashboard theme.
6. **Overlays.** Dialogs, toasts, the command palette and editor popovers are portalled outside the dashboard root and keep the app theme, so they stay legible whatever the user designs.

### 6.3 Size and zoom

All app dimensions are `rem` (Tailwind utilities, tokens, `--cc-grid-row`, `useGridMetrics`, `useFit`), and `rem` always resolves against `<html>`. A font size on the dashboard root would change nothing. Two mechanisms are used, chosen by who owns the window:

| Where | Mechanism | Factor |
|---|---|---|
| **Presentation** (owns the window) | root font size. `PresentationShell` sets `data-cd-present` and the custom property `--cd-root-px` on `<html>`; one rule `html[data-cd-present] { font-size: var(--cd-root-px) }` applies it. The value is always **px**, never `%` (a percentage would multiply with the large-screen steps and repeat the known kiosk-scale quirk at ≥ 2560 / 3840 px). Canvases are redrawn at the new size and stay sharp; `transform: scale` is not used because it blurs ECharts canvases above 1 | see below |
| **View mode** (shares the window with the shell) | CSS `zoom: z` on the sheet; the sheet's layout width is `available width ÷ z`, so it still fills its area | `z = size scale` |
| **Editor and Preview** | the same CSS `zoom` on the sheet; layout width is `device width ÷ size scale` | `z = editor zoom × size scale` |

Consequences and rules:

- **One factor in the editor.** Editor zoom and size scale multiply into the single `z` that is passed to `createScaledStrategy(z)` (§5.4.1) and to the chrome layer's measuring (§5.4.3). The toolbar shows the editor zoom only ("Fit · 69%"); "100 %" means: one sheet pixel at the dashboard's size scale equals one screen pixel as in view mode.
- **Logical width.** The device layout is chosen from the logical width (`width ÷ size scale`, §4), exactly as browser zoom behaves: a dashboard at 150 % on a 1400 px area has 933 logical px and uses the Tablet layout.
- **Fold guide.** It is drawn at the logical Desktop width (`1280 px ÷ size scale` × aspect ratio), so a larger size scale puts fewer rows above the fold.
- **Presentation root size.** With base `B` = the app's root size for the window (16 px, 18 px from 2560 px, 27 px from 3840 px, as in `tokens.css`):
  - Scale *Fit screen*: `--cd-root-px = 16 px × min(window width ÷ W, window height ÷ H)`, with `W = 1280 px ÷ size scale` and `H` = height of the content above the fold guide (without a fold guide: the height of the whole Desktop layout). Fit replaces the large-screen base; the size scale takes effect through `W`.
  - Scale *Fit width*, *100 %*, *125 %*, *150 %*: `--cd-root-px = B × size scale × (1 · 1 · 1.25 · 1.5)`.
  - The result is rounded to 0.5 px and limited to 10–64 px.
- **[verify]** CSS `zoom` on an ancestor together with ECharts pointer hit-testing (tooltip position, legend clicks, data zoom) and with `createScaledStrategy`. Fallback if either fails: the sheet is scaled with `transform: scale(editor zoom)` in the editor only (drag code is the same, a slight blur below 100 % is acceptable for an editing surface), the **size scale takes effect in presentation only**, view mode renders at 100 %, and the Style tab says "Applies in presentation mode" below the slider.
- Zoom changes are not animated (§14).

### 6.4 Time ranges

- The app's `RANGE_OPTIONS` (`lib/series.ts`) gains **6 h**; the set is 1 h · 6 h · 24 h · 7 d · 30 d.
- **Dashboard range.** Every dashboard stores a **default time range** (default 24 h; set in the editor toolbar, §5.2, or the Dashboard panel). A widget whose Time range is "Dashboard" uses, in this order: `?range=` of the URL (view and presentation), the range chosen in the Preview pill (Preview only, not stored), the dashboard's default range. The editor and presentation have no page header; they always have a defined range through the default.
- **Per-widget ranges.** A source does not accept every range. The Data tab lists only supported ranges:

| Widgets | Source | Supported ranges |
|---|---|---|
| All history charts (`/api/history`: CPU, cores, RAM, load, temperatures, GPU, disk, I/O, Download / Upload Speed, Traffic History chart, container charts) | history store | 1 h · 6 h · 24 h · 7 d · 30 d |
| Traffic History totals row · Network Traffic Distribution with measure "volume" | `/api/traffic` | 6 h · 24 h · 7 d · 30 d (no totals at 1 h) |
| Global Traffic Map · Incoming Connections · Top Countries · Top IP Addresses (proxy accesses) | `/api/geo` | Live · 1 h · 24 h · 7 d · 30 d (no 6 h) |
| Security Events · Top IP Addresses (conspicuous addresses) | `/api/security` | 24 h · 7 d (fixed windows of the source) |
| Failed Login Attempts | `/api/security` | 24 h · 7 d |
| Status Indicator (service check) · Information Card (latency, packet loss) | `/api/services` | 24 h · 7 d · 30 d |
| Critical Errors · Warning Overview · System Event Timeline | `/api/logs`, `/api/logs/stats` | 1 h · 6 h · 24 h · 7 d · 30 d |

- **Resolution of an unsupported range.** When "Dashboard" resolves to a range the widget's source does not support, the widget uses the **nearest supported range** (the next longer one; if none is longer, the longest) and shows a **range pill** in its header with the range actually displayed (`off` pill, for example "24 h", tooltip "This widget cannot show 6 h. It shows 24 h."). Widgets that show the dashboard range carry no pill. A request never relies on a server-side fallback: the client always sends a range the endpoint accepts.
- **Refresh on long-running dashboards.** Live widgets follow the WebSocket; history charts with ranges above 1 h refetch on a schedule (6 h and 24 h every 60 s, 7 d every 15 min, 30 d every hour) so a wall display never shows a frozen chart (G5). Identical requests of several widgets are shared.

### 6.5 Availability resolver

One function decides the state of §5.3 for a widget instance: `resolveAvailability(type, settings, sources, payloads) → { state, reasonKey, reasonArgs, instead }`. Inputs are `GET /api/sources` and the quality fields that the live payloads already carry. Nothing is hard-coded for a particular server (DS §14 instance neutrality), and every reason sentence is generic and built from data.

| Widget | Requirement checked | Reason when missing (data in `<…>` comes from the payload) |
|---|---|---|
| GPU Usage | `gpu.igpuQ` usable, or a host-visible GPU in `gpu.dgpu` | no GPU known: "No GPU is reported by the host." · passed through: "Passed through to VM <dgpu.vm>." |
| GPU Temperature | a GPU temperature, else the CPU package temperature (state Limited, pill "= CPU package"), else unavailable | "No temperature sensor is reported for this GPU." |
| VRAM Usage | – (**not collected**, [backend]) | "The Command Center does not collect video memory yet." |
| GPU Power Consumption | `gpu.igpuPower` usable. The collector reports it as unavailable on every server today (**not collected**, [backend]) | the reason text of the source quality field, else "The Command Center does not collect GPU power yet." |
| GPU Fan Speed | – (**not collected**, [backend]). `sensors.fans` holds system fans only and is not used as a substitute | "The Command Center does not collect GPU fan speed yet." |
| Network Traffic Distribution, measure "volume" | `net.volume` | "Traffic volume is not recorded on this server." (state Limited: measure "current rate" still works) |
| Geo widgets | Geo-IP database loaded; proxy access log source | "No Geo-IP database loaded." with the link to Settings · "No proxy access log is configured." |
| Security Events check "Firewall", log category "firewall" | `logs.firewall` | hatched check item / hatched category: "not monitored" |
| Status Indicator, Information Card | the chosen subject exists | `off` with "Not found: <name>" (a missing subject is not an unavailable source) |
| Every other data widget | its topic or endpoint is listed as active in `/api/sources` | the reason text of the source entry |

- **Checking.** Until `/api/sources` has answered **and** the first payload of the widget's topic has arrived (`getLatest()` is undefined on a fresh load), the state is *Checking*: skeleton on the canvas, no hatching, no counter. A widget never flashes "unavailable" during load.
- The state is re-evaluated whenever the source list or a quality field changes. A widget whose source appears starts showing data without any action.
- The counters "n unavailable sources" (canvas footer, cards, templates) count the states *Not available* and *Not collected*.

### 6.6 Streams and backfill

Lists that are fed by a stream start empty after a reload unless they are backfilled. Every list widget states its backfill:

| Widget | Live source | Backfill on mount |
|---|---|---|
| Live Log Stream · Critical Errors | stream `logs` | `/api/logs` with the widget's filters |
| Recent Events | stream `events` | `/api/logs` (log events) and `/api/alerts` history (alert events). Kinds without a history endpoint (container state changes) are shown from the moment the dashboard was opened; when such a kind is selected the footer says "Container events since <time opened>" |
| Security Events | topic `security.event`. It is a state topic that replays its last value on subscribe and collapses values within one flush, so it is consumed as "latest event", and rows are de-duplicated by (time, kind, address) | `/api/security` `recent` |
| Incoming Connections | stream `geo.live` | `/api/geo` for the chosen period |

**History keys.** History is requested by key, and keys must match `/^[\w.:\- /]{1,120}$/` (ASCII). A container, VM or owner whose name contains other characters has no history: its chart variants show the value-unavailable pill "No history for this name" (DS §6.20) instead of an empty chart; live variants work. One request carries at most 64 keys; the CPU history heatmap splits its request above 64 threads.

---

## 7. Widget library catalogue

### 7.1 Conventions

- **Sizes** are `W × H` in cells of the 12-column desktop grid, rows of 56 px. "Default / Min". They are defined in this catalogue, independently of the Overview page: Overview widgets are sized for 16 columns through `sizeFor`, which is not reused. Reused Overview widgets contain absolute row thresholds (`RamBudget` rows < 6, `GpuIgpu` rows ≥ 4, `GeoSummary` rows ≥ 5); each reused widget is checked at its catalogue default and minimum size, and a threshold that hides content at the default size is changed to a container query.
- **Variants** are the display forms offered under Visualization › Variant. The first one is the default. Every variant reuses existing primitives: compact stat = `KpiTile`; gauge = `Ring` (270° arc, no needle); line / area / stacked = `TimeSeries`; bars = `Bar`, `SplitBar`, `TopList`; tables = `DataTable`; matrix = status matrix. A donut is offered only for distribution widgets.
- **Common settings** exist on every widget and are not repeated: General (title, description, header, link target, device visibility, position, size, lock) and Appearance (§5.6.4). Data widgets additionally have Update interval, Unit and Decimals where a number is shown, and Time range where a history is shown. Chart variants additionally have Line thickness, Fill area, Smooth lines, Legend, Grid lines, Animate updates, Colours, Y scale.
- The columns below list only what is **specific** to the widget. D = Data tab, V = Visualization tab.
- **Availability** is derived at runtime for every widget instance by the resolver of §6.5. The column "Source and availability" names the source and what the widget shows when it is partial or missing. Three widgets are **not collected** on any server today (§7.2).
- **Time range**: where a widget has a range, the supported values are those of §6.4.

### 7.2 The unavailable state

Applies whenever the resolver (§6.5) returns *Not available on this server* or *Not collected*.

**Three widgets are not collected on any server today:** **VRAM Usage, GPU Power Consumption and GPU Fan Speed**. The code has no collector for video memory, reports GPU power as unavailable on every server, and knows system fans only. These widgets are part of the catalogue because the brief requires them; they are *shown with an unavailable state, data source not provided*, everywhere, until the collectors exist ([backend], Appendix A). No source "appears later" for them without a new release.

| Where | What the user sees |
|---|---|
| Library | collapsed hatched group "Not available on this server · n"; tile with hatched glyph and "No data source" or "Not collected yet" (§5.3) |
| Canvas, View, Presentation | the widget keeps its frame, title and size. The content is the **hatched block** of DS §6.20: `circle-slash`, title "Data source not provided", one generic, data-derived reason sentence (§6.5), and "Instead: …" where something related exists. The header carries the hatched pill "No data source". No value, no `0`, no empty chart axes |
| Small sizes (≤ 2 × 2) | hatched block with the micro label, the title line and one reason line; the full text is in the tooltip |
| Properties panel | Data and Visualization tabs stay available (settings are kept for a server or a version that has the source); the source footer is hatched: "Source: GPU memory · not provided"; one row "Replace with …" offers the related widget when one exists |
| Canvas footer, cards, templates | a hatched counter "2 unavailable sources" |
| While availability is unresolved | skeleton, state *Checking* (§6.5). The unavailable block appears only after the resolver has an answer |
| If the source appears (a database is loaded, a device is returned to the host, a later version collects the value) | the widget starts showing data without any action; nothing has to be reconfigured |

An unavailable widget is never an error: no yellow, no red, no retry button. If a source exists but fails, the **Error** state of DS §6.20 applies instead.

### 7.3 System

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **CPU Usage** `sys.cpu` | total CPU utilisation at a glance | 3×2 / 2×2 | Compact stat with sparkline · Gauge · Line chart · Bar | D: show temperature, power, load in the sub-line (toggles) · series "Total" or "Per owner" (host, each VM) · range. V: variant · warning / critical thresholds (default from the alert rule) · colours | topic `cpu`, history `cpu.total`, `cpu.owner.*`. Available. Power missing → sub-line shows `–` with "not measurable" |
| **CPU Core Usage** `sys.cores` | utilisation of every logical CPU, grouped by owner | 5×4 / 4×3 | Cell heatmap with owner brackets · Bars per thread · History heatmap (thread × time) | D: value in the cell (utilisation · clock · temperature) · group by owner (toggle) · split P/E rows · range (history variant) | `cpu.perThread`, history `cpu.t<n>`. Available. History variant is omitted below 640 px width; above 64 threads its request is split (§6.6) |
| **RAM Usage** `sys.ram` | memory in use against the total | 3×2 / 2×2 | Progress bar · Gauge · Budget bar (committed per consumer) · History (stacked area) | D: emphasis "Used" or "Available" · show cache · show buffers (live variants only) · show ZFS ARC · show swap (live variants only) · range. V: thresholds (default 85 % / 92 %) | topics `mem`, `membudget`; history `mem.used`, `mem.cache`, `mem.available`, `mem.arc`, `mem.usedPct`. Available. **Limited:** swap and buffers are not recorded; in the History variant their legend entries are hatched with the tooltip "No history is recorded for swap / buffers" and no series is drawn. Hosts without swap show the pill "No swap" (DS §8.2) |
| **System Load** `sys.load` | load average over time | 6×4 / 4×3 | Line chart (1-minute load) · Three values 1 · 5 · 15 · Compact stat | D: per thread (divide by thread count) · range. V: threshold line | `cpu.load`, history `load.1`. Limited: history exists for the 1-minute load only; footer sentence says so in the chart variant |
| **Uptime** `sys.uptime` | time since boot | 2×2 / 2×1 | Duration · Boot date and time · Both | D: format short ("3 d 4 h") or long | `cpu.uptime`. Available |
| **System Temperature** `sys.temp` | the temperatures that matter | 3×2 / 2×2 | Hottest value with source name · Sensor list with temperature edge · Gauge · Line chart | D: sensors (multi-select, up to 6; default CPU package, hottest disk, board maximum) · unit °C / °F · range. V: thresholds by sensor kind (DS §2.5) | topic `sensors`, history `temp.*`, `cpu.temp`. Available. Fans are not part of this widget |

### 7.4 GPU

All GPU widgets have D: **GPU** (Select, when more than one GPU is known). A GPU that is passed through to a VM is selectable and then shows the unavailable block "Passed through to VM <name>" (DS §12.2), with the name taken from `gpu.dgpu.vm`. All reasons come from §6.5.

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **GPU Usage** `gpu.usage` | utilisation of the GPU | 3×2 / 2×2 | Compact stat · Gauge · Line chart · Engine bars (Render, Video, …) | D: engines shown (multi-select) · range | topic `gpu` (`gpu.igpuQ`), history `gpu.busy`, `gpu.eng.*`. **Limited** where only part of the GPUs report telemetry; footer sentence about virtual functions where it applies (DS §7.2). Unavailable when the host reports no GPU telemetry |
| **GPU Temperature** `gpu.temp` | temperature of the GPU | 2×2 / 2×2 | Compact stat · Gauge · Line chart | D: unit · range. V: thresholds | **Substitute value** when the GPU has no sensor of its own: the CPU package temperature is shown with the pill "= CPU package". Without any temperature: unavailable |
| **VRAM Usage** `gpu.vram` | video memory in use | 3×2 / 2×2 | Progress bar · Gauge · Compact stat | D: emphasis used / free. V: thresholds | **Not collected** ([backend]): shown with an unavailable state, data source not provided. Reason: "The Command Center does not collect video memory yet." Instead: RAM Usage |
| **GPU Power Consumption** `gpu.power` | electrical power of the GPU | 2×2 / 2×2 | Compact stat · Line chart | D: range | **Not collected** ([backend]; `gpu.igpuPower` is reported as unavailable on every server): shown with an unavailable state, data source not provided. Reason from the source's quality field, else "The Command Center does not collect GPU power yet." Instead, when CPU package power is measured: "CPU package power is available" with the action "Replace with Information Card · CPU power" |
| **GPU Fan Speed** `gpu.fan` | fan speed of the GPU | 2×2 / 2×2 | Compact stat (RPM or %) · Gauge | D: unit RPM / % | **Not collected** ([backend]; `sensors.fans` holds system fans only): shown with an unavailable state, data source not provided. Reason: "The Command Center does not collect GPU fan speed yet." |

### 7.5 Storage

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **Storage Overview** `sto.overview` | fill level of the array and every pool | 4×3 / 3×2 | Fill bars per array / pool · Capacity stat (used of total) · Split bar by share | D: pools included · show free instead of used · show parity pill | topic `storage`. Available |
| **Disk Usage** `sto.usage` | fill level per disk | 4×4 / 3×3 | Bar list · Table (size, used, free) · Fullest disk only | D: scope (disks · pools · shares) · selection · sort (fill · name). V: thresholds (default 80 % / 90 % or the disk's own) | `storage.disks`, history `disk.<name>.usedPct`. Available. Parity rows read "no usage (parity)" |
| **Disk Temperatures** `sto.temps` | temperature per disk | 4×4 / 3×2 | List with temperature edge · Line chart · Hottest disk stat | D: disks · unit · range | `Disk.temp`, history `disk.<name>.temp`. Available. A spun-down disk reads "spun down", a disk without a sensor `–` with "no temperature sensor" |
| **Disk I/O** `sto.io` | read and write rates | 6×4 / 4×3 | Mirrored chart (read above, write below) · Bars per device · Compact stat | D: devices (multi-select or "All") · combined / per device · range | topic `diskio`, history `io.<device>.*`. Available. Limited: utilisation has no history |
| **SMART Status** `sto.smart` | health of all disks | 4×3 / 3×2 | Summary ("5 ok · 1 notice") · Disk list with pills · Matrix | D: disks · show power-on hours · show wear | `Disk.smart`. Available. Footer: "Values from Unraid's last poll. Disks are not woken for this." |
| **Array Status** `sto.array` | state of the array and the parity check | 3×2 / 2×2 | State · State with parity progress · Detailed (state, mover, last check, errors) | D: show mover · show last check | `storage.array`, `storage.parity`. Available |

### 7.6 Network

All network widgets have D: **Interface** (Select, default "Main interface").

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **Download Speed** `net.down` | current receive rate | 3×2 / 2×2 | Compact stat with sparkline · Gauge (against link speed) · Line chart | D: unit (Auto · bit/s family · byte/s family) · range · sub-line (None · Peak in range with its time) | topic `net`, history `net.<iface>.rx`. Available. Gauge is offered only when the interface reports a link speed. The peak needs the maximum series (see Traffic History) |
| **Upload Speed** `net.up` | current send rate | 3×2 / 2×2 | as Download Speed | as Download Speed | `net.<iface>.tx`. Available |
| **Network Throughput** `net.throughput` | both directions together | 3×2 / 3×2 | Two values ↓ ↑ · Combined total · Mirrored mini chart | D: combined or separate · show utilisation · show connections · show errors | topic `net`, `conns.summary`. Available |
| **Traffic History** `net.history` | traffic over a chosen period | 7×5 / 4×3 | Mirrored areas · Stacked · Lines | D: range · totals row (volume ↓ ↑, peak). V: peak line (maximum) · zoom strip | history `net.<iface>.rx/tx`, `/api/traffic`. Available. Totals are not available for 1 h: the row shows `–` with "from 6 h". Peak line and peak values use the **maximum** per bucket; `useHistory` discards it today and must be extended to return it, because averages under-report peaks |
| **Active Connections** `net.conns` | number and kind of open connections | 3×2 / 2×2 | Count with sparkline · Split (inbound · outbound · public) · Table of connections (≥ 6×4) | D: scope (all · external only) · sort · rows | `conns.summary`, `conns`. Available. The column "Volume" is hatched: not recordable (DS §12.2) |
| **Network Interfaces** `net.ifaces` | state and rates of the interfaces | 6×4 / 4×3 | Table · Cards · Compact list | D: kinds (physical, bridge, Docker, VM) · columns · include container interfaces | topic `net`, `/api/network`. Available. Virtual interfaces show `–` for utilisation. Container interfaces (veth) exist only in the `/api/network` snapshot: with the option on, those rows are polled every 10 s and marked "10 s" instead of the live mark |
| **Network Errors** `net.errors` | errors and drops | 3×2 / 2×2 | Counters (errors · drops) · List per interface | D: interfaces · count "since boot" or "since this dashboard was opened" | `Iface.rxErrs/txErrs/rxDrop/txDrop`. **Limited:** cumulative counters only; no rate history. The limitation is stated in the footer |
| **Network Traffic Distribution** `net.distribution` | who causes the traffic | 5×4 / 4×3 | Top list with ↓ / ↑ split bar · Stacked bar · Donut | D: by (containers · VMs · interfaces) · measure (current rate · volume in range) · range · entries (5 · 8 · 12) plus "Others" | topic `docker`, `/api/traffic`. Available. Limited: host-network containers are counted under "Host" (info sentence in the footer); volume needs a range of 6 h or more |

### 7.7 Geo & Security

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **Global Traffic Map** `geo.map` | where connections come from and go to | 8×6 / 5×4 | Compact (map and counters) · Full (legend, tunnel tile, labels, latest ticker) | D: period (Dashboard · Live · 1 h · 24 h · 7 d · 30 d) · direction (Inbound · Outbound · Both). V: map style (Follow theme · Dark · Light) · country labels · markers shown (HTTP · Direct · Approximate · Outbound) · light points · height through H | `/api/geo`, stream `geo.live`. Available. "Dark" and "Light" put `data-theme` on the map element and need the selector change of §6.2. The attribution "IP Geolocation by DB-IP" is always visible and cannot be removed. Without a geo database: unavailable block "No Geo-IP database loaded" with the link to Settings. All rules of DS §7.6 apply (tunnel accesses are never placed on the map) |
| **Incoming Connections** `geo.incoming` | the latest inbound accesses | 4×4 / 3×3 | Live list · Count stat · Timeline bars by kind | D: kinds · period · rows | `geo.live`, `/api/geo`. Available. Tunnel accesses read "Origin hidden" (hatched pill) |
| **Top Countries** `geo.countries` | countries by number of accesses | 4×4 / 3×3 | Bar list split by kind · Table · Top 3 | D: direction · period · entries | `/api/geo` `topCountries`. Available. Needs the geo database |
| **Top IP Addresses** `geo.ips` | most frequent sources | 4×4 / 3×3 | List · Table | D: basis (proxy accesses · conspicuous addresses 7 d) · entries · show location | `/api/geo` `topIps`, `/api/security`. Available. A tunnel address, if present, is the first row, hatched, labelled "via tunnel (source unknown)" |
| **Security Events** `sec.events` | what the security view noticed | 5×4 / 3×3 | Event list · Situation (state with checklist) · Timeline bars by kind | D: kinds · minimum level · period (24 h · 7 d) | `/api/security`, topic `security.event` (backfill and de-duplication: §6.6). Available. "Firewall" appears as a hatched check item: not monitored |
| **Failed Login Attempts** `sec.logins` | failed sign-ins over time | 4×3 / 2×2 | Count (24 h) · Bars per hour · Latest attempts | D: period (24 h · 7 d) | `/api/security` (timeline rows are bucket, kind, count). Available. Footer "Observation only. The Command Center blocks nothing." A filter by service (SSH, WebGUI) is not offered: the service exists only inside a translated text of the source ([backend]) |

### 7.8 Docker

Custom dashboards are read-only for containers: no start, stop or restart. The header arrow leads to Docker. History charts per container depend on the history-key rule of §6.6.

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **Container Overview** `dkr.overview` | how many containers run | 3×2 / 2×2 | Count with status matrix · CPU / RAM overview · Count only | D: include VMs | topic `docker`. Available |
| **Running Containers** `dkr.running` | list of containers with key figures | 4×4 / 3×3 | Compact list · Cards · Status only | D: sort (CPU · RAM · network · name · uptime) · rows · columns · filter (all · running · selected) | topic `docker`. Available |
| **Container CPU Usage** `dkr.cpu` | CPU per container | 5×4 / 3×3 | Top list · Lines (top 5) · Stacked area | D: containers (Auto top N · selected) · scale ("100 % = one thread" · "% of host") · range | `Container.cpu`, history `ctr.<name>.cpu`. Available |
| **Container RAM Usage** `dkr.ram` | memory per container | 5×4 / 3×3 | Top list · Lines · Stacked area | D: containers · relative to limit or absolute · range | `Container.mem`, history `ctr.<name>.mem`. Available. Containers without a limit show no limit tick |
| **Container Network Traffic** `dkr.net` | traffic per container | 5×4 / 3×3 | Top list with ↓ / ↑ split bar · Mirrored lines | D: containers · range | `Container.netRx/netTx`, history `ctr.<name>.rx/tx`. Available. Limited: host-network containers show `–` and the hatched pill "Network not separable" |
| **Container Status** `dkr.status` | health of chosen containers | 4×3 / 2×2 | Status matrix · Problems only (crashed, unhealthy, restarting) · Single container tile | D: containers · show health check · show uptime | topic `docker`. Available. "Problems only" with nothing to show: green tick and "All containers healthy" |

### 7.9 Logs & Events

| Widget | Purpose | Default / Min | Variants | Specific settings | Source and availability |
|---|---|---|---|---|---|
| **Live Log Stream** `log.stream` | log rows as they arrive | 8×5 / 4×3 | Compact rows · With source column · Wrapped messages | D: minimum severity · categories · sources · text filter · group repeats `×n` · follow | stream `logs`, `/api/logs` for the first rows. Available. Filtering happens in the widget, so several streams with different filters work side by side. Categories without a source (firewall) are hatched in the selection |
| **Recent Events** `log.events` | important events in plain language | 4×5 / 3×3 | Event list · Compact (time and title) | D: minimum level · kinds (alerts, containers, security, logs) · rows | stream `events`; backfill from `/api/logs` and `/api/alerts` (§6.6). Available. Limited: container events have no history and are listed from the moment the dashboard was opened |
| **Critical Errors** `log.critical` | errors that need attention | 4×4 / 3×2 | List · Count · Count with the latest entry | D: severities (ERROR and CRITICAL · CRITICAL only) · period | `/api/logs`, stream `logs`. Available. Nothing found: green tick and "No critical errors in the last 24 h" |
| **Warning Overview** `log.warnings` | warnings by origin | 4×3 / 3×2 | Bars by category · Count · List | D: period · categories | `/api/logs/stats`. Available |
| **System Event Timeline** `log.timeline` | when things happened | 8×3 / 4×2 | Stacked bars by severity | D: range · severities · event markers (last boot · last parity check · container crashes) | `/api/logs/stats` `timeline` (bucket × severity). Available. **Limited markers:** last boot is computed from `cpu.uptime`; the parity marker is the most recent run only (`parity.lastStart` / `lastEnd`); container crashes come from a `/api/logs` query for the range. Earlier boots and parity runs are not known; the marker legend says "last boot", "last parity check". A variant "by category" is not offered: the source has no category per time bucket ([backend]) |

### 7.10 General

These widgets have no data source (except Status Indicator and Information Card) and therefore no live mark and no unavailable state.

| Widget | Purpose | Default / Min | Variants | Specific settings |
|---|---|---|---|---|
| **Text** `gen.text` | a line or a short paragraph | 3×1 / 1×1 | Plain · On panel | Text (500 characters, plain) · size (S–XL) · weight · alignment · vertical alignment |
| **Markdown** `gen.markdown` | formatted notes | 4×3 / 2×1 | Plain · On panel | Content (4,000 characters) with a formatting bar. Supported: headings, bold, italic, inline code, code block, lists, links, horizontal rule. Not supported and shown as typed: HTML, images, scripts. Rules below |
| **Clock** `gen.clock` | the time | 3×2 / 2×1 | Digital · With seconds · With date | 24 h / 12 h · time zone (server · this device) · label |
| **Date** `gen.date` | the date | 3×1 / 2×1 | Long · Short · Weekday and date | show calendar week |
| **Custom Header** `gen.header` | a title band for a dashboard or an area | 12×1 / 3×1 | Title · Title with subtitle · Title with host name and system status | Title · subtitle · icon · accent marker · alignment · size |
| **Divider** `gen.divider` | a line between areas | 12×1 / 1×1 | Horizontal · Vertical · With label | style (solid · dashed) · colour · thickness 1–2 px · label |
| **Spacer** `gen.spacer` | deliberate empty space | 2×1 / 1×1 | – | none. In the editor a dashed `line-2` frame labelled "Spacer"; invisible elsewhere |
| **Status Indicator** `gen.status` | one state at a glance | 3×1 / 1×1 | Dot with label · Pill · Tile | D: subject (system status · array · a service check · a container · a ping target · a data source) · label. The dot shape and word follow DS §2.3. Subject missing → `off` with "Not found: <name>" |
| **Information Card** `gen.info` | one labelled value | 3×2 / 2×1 | Value · Value with sparkline · Static text | D: value (static text, or a metric from the list: CPU, memory, CPU temperature, CPU power, disk temperature and fill per disk, container memory, receive / send rate, latency, packet loss) · subject · label · sub-line · unit · decimals. V: thresholds |

**Markdown rendering rules (G10)**

- The renderer is a small hand-written tokenizer that produces **React nodes**. No Markdown library, no `innerHTML`, no `dangerouslySetInnerHTML`. Anything the tokenizer does not recognise is output as text.
- Links: only the schemes `http:`, `https:` and `mailto:` become links (the address is parsed with `URL`; relative addresses and every other scheme, for example `javascript:` or `data:`, are rejected). A link is rendered with `target="_blank"` and `rel="noopener noreferrer"`. A rejected link is shown as plain text "label (address)".
- Links are inactive in the editor canvas and in presentation (`navigable` off, §6.1).
- On import, a rejected link is reported as "Adjusted" (§12.2).
Catalogue size: 6 + 5 + 6 + 8 + 6 + 6 + 5 + 9 = **51 widgets**.

---

## 8. Design mode

Toolbar mode **Design**. The selection is cleared, editor chrome on the canvas is hidden so the dashboard is seen as it will look, the library shows the **theme presets**, and the properties panel shows the dashboard design in four tabs: **Theme · Style · Layout · Background**. Every change is live and undoable.

### 8.1 Left panel: theme presets

Seven cards in one column (256 × 96 px): a miniature of three panels on the preset's background with a sample value, a bar and a curve in its colours, the name, and one line of character ("Default instrument look"). Preset names are proper names and stay English in every locale; the character line is translated. The active preset has the accent outline; if any value was changed afterwards its name carries "· edited" and a link "Reset style to preset".

- **Applying a preset** replaces all Theme and Style values of the dashboard at once (colours, radius, shadow, typography, spacing). Layout, background image, widgets and per-widget overrides stay. The canvas cross-fades in `dur-3`.
- It is **one undo step** ("Apply preset ‘Aurora’"). A toast confirms with "Undo".
- Per-widget overrides survive. If overrides exist, the toast adds "4 widgets keep their own colours · Reset them" (one more undo step).
- Below the cards: "Save current style as my preset" (stored per user, listed below the built-in ones, removable).

### 8.2 How a theme is applied

A theme is a small set of **role values**. A pure TypeScript function `deriveTheme(roles, base)` turns them into the complete list of `--cc-*` values below, and the dashboard root sets that list as inline style (scope mechanics: §6.2).

**Derived values are concrete.** `deriveTheme` computes every value itself and writes `#rrggbb` (opaque) or `rgb(r g b / a)` (translucent, the notation `tokens.css` uses). It never emits `color-mix()` or `var()`: chart code parses these strings (`hexA`, ECharts) and cannot resolve CSS functions. Every token that chart code reads is opaque `#rrggbb`. Stored role colours are hex or `rgb()` only.

Notation: `mix(a, b, t)` = linear interpolation in sRGB, `t` towards `b`; `alpha(a, x)` = colour `a` with opacity `x`; "ink" = near-black of the dark set's background or white.

| Colour role (label in the panel) | Sets directly | Derived by `deriveTheme` |
|---|---|---|
| **Background** | `--cc-bg-1` (sheet; with a gradient: its first stop) | `--cc-bg-0` = 3 % away from Text · `--cc-bg-2` = 3 % towards Text · `--cc-raster-dot` = `mix(Background, Text, 0.07)` (painted only when "Raster dots" is on) · map, with map style "Follow theme": `--cc-map-land` = `mix(Background, Text, 0.07)`, `--cc-map-land-hover` 0.14, `--cc-map-border` 0.16, `--cc-map-dot` 0.42, `--cc-map-ocean` = transparent |
| **Panel** | `--cc-surface-1` | `--cc-surface-2` = `mix(Panel, Text, 0.04)` · `--cc-surface-3` = `mix(Panel, Text, 0.08)` |
| **Border** | `--cc-line-1` | `--cc-line-2` = `mix(Border, Text, 0.12)` · `--cc-line-3` = `mix(Border, Text, 0.28)` · `--cc-grid` = `mix(Panel, Border, 0.6)` |
| **Text** | `--cc-text-1`, `--cc-map-server` | `--cc-text-2` = `mix(Text, Panel, 0.28)` · `--cc-text-3` = `mix(Text, Panel, 0.50)`, then moved towards Text until it reaches 4.5 : 1 on Panel · `--cc-text-4` = `mix(Text, Panel, 0.66)` · `--cc-map-approx` = text-2 |
| **Primary** | `--cc-accent`, `--cc-series-1` | `--cc-accent-text` = `mix(Primary, Text, 0.25)` · `--cc-accent-strong` = `mix(Primary, white, 0.35)` on a dark base, `mix(Primary, black, 0.25)` on a light base · `--cc-accent-bg` = `alpha(Primary, 0.12)` · `--cc-accent-bg-strong` = `alpha(Primary, 0.20)` · `--cc-line-accent` = `alpha(Primary, 0.45)` · `--cc-glow-accent` (the token's shadow form with Primary) · `--cc-ambient-1` = `alpha(Primary, 0.055)` · **`--cc-text-on-accent`** = the ink with the higher contrast against Primary (dark ink on a light Primary such as `#D4D4D8`, white on a dark one), always ≥ 4.5 : 1 · heat ramp: `--cc-heat-0` = surface-2, `--cc-heat-1…5` = `mix(surface-2, Primary, 0.2 / 0.4 / 0.6 / 0.8 / 0.9)`, `--cc-heat-6` = accent-strong. Meaning unchanged: live, main series, bars in the normal range |
| **Secondary** | `--cc-series-2` | `--cc-ambient-2` = `alpha(Secondary, 0.04)`. Second series (upload, write) |
| **Accent** | dashboard highlight (`--cd-highlight`, a property of the feature's own namespace, not a global token) | section markers, group brackets, Custom Header marker, icons of General widgets |

**Tokens that are re-declared, not derived** (alias tokens, §6.2 item 3): `--cc-map-http`, `--cc-map-direct`, `--cc-map-outbound` (follow series 1, 2 and 5), `--cc-shadow-popover`, `--cc-shadow-dialog` (follow line-2), `--cc-focus-ring` (follows bg-1 and the accent).

**Tokens a theme never writes** (they keep the value of the base set; a unit test asserts that `deriveTheme` has no such key):

- all status tokens (`--cc-ok*`, `--cc-warn*`, `--cc-crit*`, `--cc-info*`, `--cc-off*`, `--cc-glow-warn`, `--cc-glow-crit`). Exception: the preset High Contrast ships raised status values (§8.3);
- the hatching tokens `--cc-na-bg`, `--cc-na-hatch`, `--cc-na-hatch-strong`. Hatch values come from the base set only, in every preset;
- the temperature scale `--cc-temp-0…4` (a scale with fixed meaning, ending in the warning and critical colours);
- `--cc-series-3…10` (the base palette; individual series can be recoloured per widget);
- glass, scrim, radii other than those of §8.5, fonts other than those of §8.5, durations and easings.

Rules:

- **Status colours and hatching are not themable.** A preset chooses the dark or the light token set as its base (`data-theme` on the root, §6.2); status and hatch values come from that base.
- **Shadows.** `--cc-shadow-panel` and `--cc-shadow-raised` follow the setting "Shadow intensity" (§8.5).
- Overlays that render outside the dashboard root (dialogs, popovers of the editor, toasts) keep the app theme, so a light dashboard inside the dark app stays legible. Tooltips of dashboard content follow the dashboard (§6.1).
- The panel shows a **contrast check** under the colour roles: Text on Panel, Text on Background, Primary on Panel, each with ratio and ok / warn pill. A warning never blocks.
- A preset may **pin** derived tokens (for example its secondary text colours). A pinned value wins over the derivation until the user changes the role it derives from.

### 8.3 Theme presets

Seven built-in presets. "Base" selects the token set for everything not listed.

**Where the values live.** The repository check (`check.mjs`) rejects quoted hex literals in `web/src/**/*.ts(x)`. Preset role values and pins are therefore data in `features/dashboards/presets.json`, imported by `deriveTheme` and by the contrast check. The raised status values of High Contrast are CSS in the feature's style sheet under `[data-cd-preset="high-contrast"]` (the root carries `data-cd-preset` with the preset the design is based on, also after edits). No preset value is written in a `.ts` or `.tsx` file.

| Token role | Midnight Dark | Cyber Blue | Aurora | Minimal Dark | High Contrast | Clean Light | NOC Command Center |
|---|---|---|---|---|---|---|---|
| Base | dark | dark | dark | dark | dark | light | dark |
| Background | `#090D13` | `#050A18` → `#0A1430` (165°) | `#07110F` → `#0B1020` (135°) | `#0B0B0C` | `#000000` | `#F1F4F8` | `#020405` |
| Panel | `#0F151D` | `#0B1428` | `#0E1A1C` | `#0B0B0C` | `#000000` | `#FFFFFF` | `#070B0E` |
| Border | `#1B232D` | `#1E2F55` | `#1F3336` | `#232326` | `#8C9BB0` | `#DCE2EA` | `#14282E` |
| Text | `#E9EEF5` | `#E6EEFF` | `#E8F4F0` | `#EDEDED` | `#FFFFFF` | `#0E1621` | `#E6F6F2` |
| Text 2 / Text 3 (pinned) | `#AAB5C5` / `#7C899B` | `#A9B8DA` / `#7686AD` | `#A8C0BA` / `#7A938D` | `#A6A6A8` / `#7B7B80` | `#F0F0F0` / `#C8D0DA` | `#3C4959` / `#5D6A7C` | `#9FC0BC` / `#6E918D` |
| Primary | `#4FD8EB` | `#4DA3FF` | `#5EEAD4` | `#D4D4D8` | `#5CE1FF` | `#0891B2` | `#3FE0FF` |
| Secondary | `#A78BFA` | `#2EE6D6` | `#A78BFA` | `#8B8B92` | `#C4B5FD` | `#7C5CE0` | `#B9A5FF` |
| Accent | `#9FB3C8` | `#E879F9` | `#86EFAC` | `#4FD8EB` | `#FF9DF5` | `#64748B` | `#C4F1FF` |
| Radius | 10 px | 6 px | 14 px | 4 px | 4 px | 10 px | 6 px |
| Shadow intensity | 1 (subtle) | 2 (with glow) | 2 (soft) | 0 | 0 | 1 | 0 |
| Border width | 1 px | 1 px | 1 px | 1 px | 2 px | 1 px | 1 px |
| Widget spacing / outer spacing | 12 / 20 px | 12 / 20 px | 16 / 24 px | 16 / 24 px | 12 / 20 px | 12 / 20 px | 12 / 16 px |
| Font · size scale | Geist · 100 % | Geist · 100 % | Geist · 100 % | Geist · 100 % | Geist · 112 % | Geist · 100 % | Geist · 125 % |
| Titles | micro label | micro label | sentence case | micro label | micro label | micro label | micro label |
| Raster dots | on | off | off | off | off | on | off |

| Preset | Rationale |
|---|---|
| **Midnight Dark** | The LEITSTAND default: every role equals the app's dark token (Primary = accent, Secondary = series 2). The Accent role has no app counterpart; it is the palette's neutral blue-grey (series 10), deliberately not the info blue. A dashboard in this preset is indistinguishable from the rest of the app. Default for new dashboards |
| **Cyber Blue** | Deep navy with an electric blue primary and a cyan secondary; a slow vertical gradient and tighter corners give a technical, network-centre feel. The glow shadow is reserved for the selected and the live elements. Magenta is the highlight and never a status. The primary is a neighbour of the info blue; it stays distinguishable because info appears only as pills and dots with an icon or word, never as a series or a bar |
| **Aurora** | The softest preset: a teal-to-indigo diagonal gradient, large radii, sentence-case titles, more spacing. Mint primary and violet secondary stay clearly apart from the green of "ok" because status green appears only as small dots and pills |
| **Minimal Dark** | Panels have the same colour as the background and are defined by hairlines alone. The primary is a neutral light grey, so charts are monochrome; the single cyan highlight is kept for the live mark. For dashboards that should disappear into the wall |
| **High Contrast** | Pure black, white text, 2 px borders at 3 : 1 or better, no shadows, 112 % type. Primary, secondary and accent are light, strongly different hues (cyan, violet, pink); none is near the raised warning yellow. Status values are raised (`#4DFFA0`, `#FFD23F`, `#FF6B7A`) and, as always, carry an icon or word. Meets the app's `prefers-contrast: more` intent as an explicit choice |
| **Clean Light** | The light token set: white panels on a light grey ground with a faint shadow. The Accent role is a neutral slate, not the light info blue. For bright rooms and for printing a screenshot |
| **NOC Command Center** | Near-black for large displays, slightly green-tinted greys so the eye can rest, an ice-cyan primary and a lavender secondary that stay readable from a distance, 125 % type, compact outer spacing to use the whole screen, no shadows. Critical panels get `--cc-glow-crit` in presentation mode (DS §2.3 rule 7; selector change in §10.1). Amber, green and the info blue are deliberately **not** used as theme colours because they mean warning, ok and information. Hatching keeps the base values |

### 8.4 Tab "Theme"

Preset name with "· edited" and "Reset style to preset" · the seven colour roles as rows with colour fields · the contrast check · "Raster dots" toggle.

### 8.5 Tab "Style"

| Setting | Control | Range / values |
|---|---|---|
| Corner radius | Slider | 0–24 px (sets `--cc-radius-lg`; inner radii follow proportionally: tile = 0.7 ×, chip = 0.5 ×) |
| Shadow intensity | Slider with 4 stops | 0 none · 1 subtle (`--cc-shadow-panel`) · 2 soft · 3 raised |
| Border width | Segmented | 0 · 1 · 2 px |
| Widget spacing | Slider | 0–32 px, step 4 (grid gap) |
| Outer spacing | Slider | 0–48 px, step 4 (sheet padding) |
| Widget padding | Segmented | Compact (12) · Comfortable (16) · Spacious (20) |
| Font | Font select | Geist · Geist Mono · System UI · System serif |
| Numbers | Segmented | Sans tabular · Mono |
| Size scale | Slider with stops | 87.5 · 100 · 112 · 125 · 150 %. Scales everything in the dashboard uniformly (type, rows, paddings), like browser zoom for this dashboard only. Mechanism: §6.3 (CSS `zoom` on the sheet in view mode and editor, root font size in presentation). A font size on the dashboard root is **not** the mechanism: `rem` ignores it |
| Title style | Segmented | Micro label (uppercase) · Sentence case |
| Value size | Segmented | S · M · L (default size of key figures) |
| Header density | Segmented | Normal (40 px) · Compact (32 px) |
| Widget opacity | Slider, section "Widget surface" | 20–100 %, step 5, tick at 100 (`surfaceOpacity`, absent = 100). Default opacity of every widget surface |
| Frosted glass | Slider, section "Widget surface" | Off · 2–24 px, step 2 (`glass`, absent or 0 = off). Backdrop blur of see-through widget surfaces |

**Widget surface.** Both fields are optional Style values of `Design` (schema v1, additive); the default is stored as an absent key, and an absent key counts as the default when comparing with a preset. Built-in presets do not define them, so applying one resets them to 100 % / Off; own presets store them. Out of range is clamped and snapped to the step; a non-number is dropped on import (adjusted) and rejected by the server.

- **Effective opacity** of a widget surface = its own Appearance › Opacity (a group's value merges in as the member's own) if set, else `surfaceOpacity`. It applies to the surface colour (the Panel role or a custom background colour) via `color-mix(… <op>%, transparent)`; content is never dimmed. Background "Transparent" paints no surface and no glass.
- **Glass**: when `glass` > 0 and the effective opacity < 100, the surface gets `backdrop-filter: blur(<glass>px) saturate(1.2)` (with `-webkit-` prefix), painted on a `::before` layer behind the content (`isolation: isolate` on the frame), so the frame is neither a containing block for fixed descendants nor a backdrop root.
- **Mechanism**: the root carries `--cd-surface-op`, `--cd-glass` and `--cd-surface-filter` (`rootVars`), so a design change re-renders no widget; a widget's own values are `--cd-w-op`, `--cd-w-base`, `--cd-w-bg` and `--cd-w-filter` on its wrapper (`appearanceStyle`). Widgets that paint their own panel inside a bare frame (Text and Markdown "On panel") use the class `cd-surface`, which gets the same surface, glass and "Reduce transparency" rules.
- **Sections** with a background (Panel or a colour) mix it at `--cd-surface-op` but get no glass (a blurred section would become the backdrop root of its widgets). **Group frames** paint no surface and are unaffected.
- **Reduced transparency**: under the app's "Reduce transparency" setting (`html[data-glass="off"]`), widget and section surfaces render at 100 % without blur; Transparent stays transparent. `prefers-reduced-transparency` is deliberately not applied to dashboards: the opacity is an explicit per-dashboard choice, and Windows reports `reduce` whenever "Transparency effects" is off.
- **Hints** in the tab: "Glass shows only on widgets below 100 % opacity." when glass is on at 100 %; with an image background and opacity below 60 %, "Low opacity over a busy image can hurt legibility; frosted glass helps." (warning while glass is off, info otherwise).

### 8.6 Tab "Layout"

| Setting | Control | Values |
|---|---|---|
| Grid columns | Segmented, per device | Desktop 8 · 12 · 16 · 24 · Tablet 6 · 8 · Mobile 2 · 4. Changing it re-flows that device's layout with the width scaling rule of §5.4.1 (widths **and minimums** scale; one undo step) with a preview note "12 → 16 columns: widths are scaled, nothing is removed" |
| Auto-arrange | Toggle | on = widgets float up; off = free placement |
| Width | Segmented | Full · Constrained |
| Maximum width (Constrained) | Select | 1280 · 1440 · 1600 · 1920 px |
| Alignment (Constrained) | Segmented | Left · Centre |
| Section spacing | Slider | 0–64 px, step 4 |
| App sidebar when viewing | Segmented | Normal · Collapsed · Hidden (a non-persistent override, §4) |
| Default time range | Select | 1 h · 6 h · 24 h · 7 d · 30 d (default 24 h; also in the editor toolbar, §5.2 and §6.4) |
| Fold guide | Select | Off · 16 : 9 · 16 : 10 · 21 : 9 (the dashed line on the canvas that shows what fits on one presentation screen) |

### 8.7 Tab "Background"

| Type | Controls |
|---|---|
| **Solid** | one colour field (the Background role) |
| **Gradient** | two colour fields, angle (dial stepper 0–360°, presets ↓ ↘ →), "Fixed while scrolling" toggle. Fixed is implemented as a separate layer behind the content that is `position: sticky` at viewport size; `background-attachment: fixed` is not used (unsupported on iOS, repaints on every scroll) |
| **Image** | section "Image": drop zone / "Choose image" ("Replace image" once set) · size readout · "Remove image". Section "Placement": fit (Cover · Contain · Tile) · placement preview · focal point X / Y · zoom · presets (3 × 3 anchor grid) · "Position on canvas" · "Reset position" · dim (slider 0–90 %, a scrim in the Background colour so text stays legible, default 55 %) · blur (0–24 px, see below) · "Fixed while scrolling" |

The Dashboard panel (nothing selected, Build mode) has a **Background image** button next to "Open Design mode"; it opens Design mode on this tab.

**Placement model.** The image background stores `fit`, the 3 × 3 anchor `position` and three optional fields (schema v1, additive):

| Field | Meaning |
|---|---|
| `focusX`, `focusY` | Free focal point in % of the image, 0–100 (0 = left / top), two decimals. Both or neither: a lone or non-numeric axis drops both on import (adjusted) and the anchor applies. When present they override `position`; `position` is still written as the nearest anchor (each axis snapped to 0 / 50 / 100 by thirds) so older readers degrade gracefully |
| `zoom` | Integer %, stored 25–400, absent = 100. Effective range: Cover 100–400 (never reveals gaps), Contain and Tile 25–400 |

Documents without these fields render exactly as before (anchor position, 100 %).

**Rendering** (`imageLayerStyle` in `render/style.ts`). The image is its own layer inside a clipping box that fills the dashboard root (or the sticky fixed layer), below the sheet; the scrim and the raster dots lie above it. `background-position` is `x% y%` with x / y the focal point (or the anchor's 0 / 50 / 100). Cover and Contain: `background-size` is the fit, no repeat, and the zoom is a `transform: scale(zoom / 100)` with `transform-origin` equal to the background position, so the focal point stays in place while zooming. Tile: the tile is `width × zoom / 100` CSS px wide, repeated, no transform.

**Placement controls**

| Control | Behaviour |
|---|---|
| Placement preview | The image drawn with the renderer's own layers, in the shape of the image's real box on the canvas (the whole sheet, or one screen when fixed; a tall sheet gives a narrow box at most 16 rem high), with tiles scaled by preview width / sheet width, so the crop and the tile density match the dashboard; before the canvas has drawn the image it falls back to the shape of the current editor device (Desktop 16 : 10, Tablet 3 : 4, Mobile 9 : 19.5). With the scrim and a sample "Aa" in the Text colour. A crosshair marks the focal point. A focusable 2D slider ("X 50 %, Y 50 %"): dragging moves the image with the pointer; arrow keys move the focal point 1 %, `Shift` 10 % |
| Focal point | X and Y steppers, 0–100 % |
| Zoom | Slider in %, step 5, tick at 100; 100–400 for Cover, 25–400 for Contain and Tile. Help for Cover: "Cover never zooms below 100 %, so no gaps appear." |
| Presets | The 3 × 3 anchors as quick presets: a click writes the anchor and its focal point. A cell is highlighted only while the focal point sits exactly on it. Also available for Tile |
| Position on canvas | Toggles the on-canvas overlay (below); reads "Done positioning" while it is on |
| Reset position | Centre anchor, no focal point, zoom 100. Disabled when nothing is placed |

Dragging maps the pointer delta to the focal point so the image follows the pointer: on an axis where the image overflows the box the focal point moves against the pointer; on an axis with free space (Contain, zoom below 100) the image moves within that space; an axis that fits exactly does not move. Every focal-point change also writes the nearest anchor. One drag is one undo step, however long the pointer pauses; the step names are "Move background image", "Zoom background image", "Change background position" and "Reset background position". Replacing the image keeps fit, position, focal point, zoom, dim and fixed.

**On-canvas positioning.** "Position on canvas" lays an overlay over the dashboard sheet (widgets cannot be selected or dragged while it is on) and takes focus:

- drag: the image follows the pointer; box size and pointer movement are measured on screen, so the canvas zoom cancels out;
- `Ctrl` + wheel: zoom 10 % per notch (a touchpad pinch arrives as `Ctrl` + wheel); the plain wheel keeps scrolling the canvas and does not change the canvas zoom;
- arrow keys: focal point 1 %, `Shift` 10 %;
- a floating bar shows "X 34 % · Y 60 % · 150 %", the hint "Drag to move · Ctrl + wheel to zoom" and **Done**; `Enter` or `Esc` on the overlay also finish. When focus is elsewhere, the editor's `Esc` closes the overlay before panels; Design mode is never left.

Opening and finishing are announced. The overlay exists only in Design mode with an image background, not in Preview or a version preview, and switches itself off when that no longer holds.

Image rules (CSP, G10):

- **Processing in the browser.** Accepted input: PNG, JPEG, WebP up to 40 MiB, checked by file signature. SVG files are not accepted. The file is decoded, scaled down to at most **3840 px** on the long edge (never enlarged), blurred if a blur is set, and re-encoded on a canvas:
  - opaque images: **WebP** when the browser's canvas encodes it (checked once with a 1 × 1 canvas), otherwise **JPEG**; quality stepped down from 0.86 to 0.44;
  - images with transparency: **PNG**, and when the PNG does not fit, WebP with alpha (if available);
  - a result in another format than requested (a browser silently falling back to PNG) is skipped;
  - only after the lowest quality failed is the next smaller long edge tried: 3840 → 3200 → 2560 → 1920 → 1600 → 1280 px (an image smaller than 3840 px is tried once at its own size).
- **Blur is baked in** during processing (canvas `filter`); no runtime `filter: blur()` runs on a wall display (DS §4.5). The blur value means px at a 1920 px long edge and is scaled with the output size. The slider re-processes from the original while it is still in memory, that is in the editing session in which the image was chosen. Later the control reads "Blur 12 px · choose the image again to change".
- **Limit: 1 MiB**, measured as the length of the resulting data-URL string. The panel shows the result ("812 KiB of 1 MiB") and, above the limit after the smallest edge and lowest quality step, "Image is too large after compression (1212 KiB). Use a smaller or simpler image."
- **Storage as an asset.** The processed image is sent once to `POST /api/dashboards/assets` and stored by the server under the hash of its bytes (the server computes the hash; `crypto.subtle` does not exist in the browser over HTTP). The dashboard stores only `{ asset: <hash>, width, height }`. The image is served from the same origin (`GET /api/dashboards/assets/<hash>`, content type from the checked file signature, `nosniff`, immutable caching), which the existing `img-src 'self'` policy allows. Drafts, the local mirror, the undo history and the ten saved versions therefore stay small. `maintain()` removes assets that no dashboard, draft or version references. The server accepts only JPEG, PNG and WebP by file signature and enforces the size limit again.
- An **export file** embeds the image as a data URL so the file is self-contained; import uploads it as an asset again (§12).
- **Addresses of external images cannot be entered**; the field does not exist.
- A legibility warning appears when Text on the dimmed image falls below 4.5 : 1.

---

## 9. Responsive editing

### 9.1 Devices

| Device | Sheet width in the editor | Used at runtime when the dashboard is | Columns (default) |
|---|---|---|---|
| **Desktop** | 1280 px (preview widths 1440 · 1920 · 2560) | ≥ 1024 px wide | 12 |
| **Tablet** | 820 px | 640–1023 px | 8 |
| **Mobile** | 390 px, inside a plain device outline (radius 28 px, `line-2`) | < 640 px | 4, used as a single-column stack |

The "used at runtime" widths are **logical** widths (width ÷ size scale) with a 16 px hysteresis (§4). Large and wall displays use the Desktop layout. In view mode the app's large-screen root size applies as everywhere (DS §5.1) and the size scale multiplies on top; in presentation the root size is computed as in §6.3. The preview widths show both in the editor.

### 9.2 Auto and custom

- **Desktop is the source.** Tablet and Mobile start as **Auto**: derived from Desktop every time Desktop changes.
  - *Tablet Auto:* widths and minimums scaled from the Desktop column count to the Tablet column count with the width scaling rule of §5.4.1, widgets re-flowed in reading order, heights kept. A group is scaled as one item and its members inside it by the same rule.
  - *Mobile Auto:* a **single-column stack** in reading order (section by section, top to bottom, left to right); every widget is full width; heights come from each widget's mobile default (key figures 2 rows, lists 4, charts 4, map 5). Spacer and vertical Divider are dropped.
- The first manual change on Tablet or Mobile (move, resize, reorder, hide) turns that device to **Custom**. A slim notice sits above the sheet: "Mobile layout is now custom. Desktop edits no longer rearrange it. · Reset to auto". The toolbar tag `AUTO` becomes an accent dot. Detaching is one undo step.
- "Reset to auto" (notice, device menu) discards the custom layout after an inline confirmation in the notice.

### 9.3 Guardrails: desktop edits never break mobile

| Event on Desktop | Effect on a **custom** Tablet / Mobile layout |
|---|---|
| Move or resize | none |
| Add a widget | appended at the end of the same section at its default size for that device; marked "New on Mobile" (info tag on the device button and on the widget when that device is opened) until the user has seen it |
| Remove a widget | removed everywhere (it is the same widget) |
| Hide per device | affects only the chosen devices |
| Change widget settings or appearance | applies everywhere (settings are not per device) |
| Change columns of Desktop | none |
| Add, reorder, delete sections | the section order is shared; widgets keep their place inside their section |

Further rules:

- A widget can never be narrower than its scaled minimum (`min'`, §5.4.1) on any device; where `min'` equals the column count the widget is full width.
- Editing on Tablet or Mobile changes **only** that device (position, size, order, visibility). The frame strip labels the values with the device name.
- **Per-widget device visibility:** the three device toggles in the frame strip, the action bar and the Outline. A widget hidden on all three devices is flagged (see below) rather than deleted.
- On Mobile the canvas offers only what makes sense: vertical reordering by drag, height by the bottom handle, half width (2 of 4 columns) by the side handle. No free horizontal placement.

### 9.4 Layout checks

The device switcher shows a warn diamond on a device with problems; clicking it lists them with "Show" (selects the widget) and "Fix" where a fix is unambiguous.

| Check | Fix offered |
|---|---|
| Widget hidden on every device | "Show on Desktop" |
| Widget below its scaled minimum (`min'`, §5.4.1). Cannot arise from a column change, which clamps; it can arise from an imported or older layout | "Resize to minimum" |
| Chart narrower than 4 columns on Tablet | "Make full width" |
| More than 14 rows before the first widget of high importance on Mobile (long scroll) | none, hint only |
| Content below the fold guide in a dashboard meant for presentation | "Open Layout" |

---

## 10. Presentation mode

Reference: `mockup/presentation.html`. For wall monitors, second screens and control rooms.

### 10.1 Start and exit

| | |
|---|---|
| Start | **Present** button (view mode, editor, card), key `F`, command palette, or the URL `…?d=<id>&present=1` |
| What happens | the app chrome disappears completely: **no status bar, no sidebar, no bottom bar, no page header, no page padding, no connection banner** (unlike kiosk mode, which keeps the status bar, G8). The dashboard fills the window on its own background |
| Fullscreen request | `document.documentElement.requestFullscreen()`, **on the root element, never on the dashboard element**: only the subtree of the fullscreen element is displayed, and tooltips, toasts, dialogs and popovers are portalled to `document.body`; a remount of the router (language switch) would also destroy a fullscreen dashboard element. The Fullscreen API works without HTTPS |
| User activation | browsers grant fullscreen only during a user gesture. The request is therefore made **synchronously inside the click or keydown handler**, before the URL changes. A presentation opened **from a URL** (`?present=1`, autostart, reload, sign-in redirect) has no gesture: it always runs chrome-free inside the window and the control pill offers "Enter fullscreen". For an unattended wall display the browser's own kiosk or fullscreen start option is the way to fill the screen; the Settings help text says so |
| Fullscreen refused or unavailable | the mode continues chrome-free inside the window; the control pill shows "Enter fullscreen" as an extra button. No error |
| Exit | the "Exit" button of the control pill · `Esc` · leaving API fullscreen. Two cases: **in API fullscreen** the browser consumes `Esc` and no `keydown` reaches the page, so exit is driven by the `fullscreenchange` event (`document.fullscreenElement` became `null` after this mode had entered fullscreen). **In the window** (fullscreen refused, URL start, or browser fullscreen through `F11`) `Esc` is handled by the capture handler of §5.7. `F11` browser fullscreen fires no `fullscreenchange` and cannot be detected; leaving it does not end presentation mode. The user returns to where presentation was started (editor or view mode; from a URL start: view mode) |
| First 4 s | a hint at the bottom centre: "Press `Esc` to exit · move the pointer for controls", then it fades |

**Changes this needs in the shell**

- A shell state `presenting` (set by `PresentationShell`, cleared on exit). While set, `Layout.tsx` renders no `Statusbar`, `Sidebar`, `BottomBar`, `ConnectionBanner` and no padding on `<main>`.
- **Shared wall-display hook.** Pointer hiding, burn-in shift and the wake lock are tied to `prefs.kiosk` today and shift `<main>`. They move into one hook `useWallDisplay(rootRef, active)` that works on a given root element; kiosk mode and presentation both use it.
- **Pause.** The app-wide pause (`setPaused`) freezes `useTopic` everywhere. Presentation calls `setPaused(false)` on entry, restores the previous value on exit, and consumes `P` (§5.7 rule 3).
- **Critical glow.** `--cc-glow-crit` is gated by `html[data-kiosk="1"] .cc-panel[data-glow="crit"]` (`app.css`). The selector is extended with `html[data-cd-present] .cc-panel[data-glow="crit"]`.
- **Root size.** `html[data-cd-present] { font-size: var(--cd-root-px) }` (§6.3). Both attributes are removed on exit, also when the component unmounts for another reason.

### 10.2 Behaviour

| Aspect | Specification |
|---|---|
| Interaction | nothing depends on hover. Widgets are interactive but not navigable (§6.1): no click leaves the page, the header arrow is not rendered, "Link target" and Markdown links are inert. The pointer hides after 3 s of rest |
| **Control pill** | appears on pointer movement, touch or any key, hides after 3 s. Bottom centre, 52 px high, glass with 24 px blur, radius 14 px: Previous · Pause/Resume rotation · Next · dashboard name · position dots · "Next: <name> in 18 s" · live state · (clock toggle) · **Exit** `Esc`. With one dashboard only: name · live state · Exit |
| Auto refresh | live data continues over the WebSocket; history charts refetch on the schedule of §6.4; a newer saved version of the dashboard is picked up within 30 s by the revision poll of §4. The app-wide pause is switched off for the duration of the presentation and `P` is consumed (§10.1): a wall display is never frozen by accident |
| **Rotation** | optional. Configured in the Present split button › "Rotation …" (popover): ordered list of dashboards with checkboxes and drag handles, interval (`Select`: 15 s · 30 s · 1 min · 2 min · 5 min, default 30 s), "Start rotation". Stored per user; started by `&rotate=1` as well |
| Rotation transition | cross-fade `dur-4`; the next dashboard is mounted 2 s before so its first data is there (two themed roots exist at once; each resolves its own chart theme, §6.2); with reduced motion a hard cut |
| **Progress indicator** | a 2 px line in the Primary colour along the bottom edge that fills during the interval (the kiosk tour idiom of DS §5.5), plus position dots in the control pill. While paused the line stops and turns `text-3` |
| Rotation controls | `→` / `←` next / previous, `Space` pause / resume (with `preventDefault`, also while a pill button has focus), `1`–`9` jump to that dashboard. Any manual switch restarts the interval. These keys never reach the shell (§5.7 rule 3) |
| **Clock / date overlay** | optional (dashboard setting "Presentation › Clock": Off · Time · Time and date; position: four corners). Mono `text-xl`, `text-2`, no background, 24 px from the edges. Off by default when the dashboard already contains a Clock widget |
| **Scaling** | setting "Presentation › Scale": **Fit screen** (default: the Desktop layout is sized so that everything above the fold guide fills the screen without scrolling), Fit width (vertical scroll allowed, no scrollbar; arrow keys scroll), 100 · 125 · 150 %. Implemented through the root font size in px; formulas and the combination with the size scale: §6.3 |
| Content taller than the screen (Fit width) | no auto-scroll. The control pill states "Part of this dashboard is below the screen edge"; the editor's fold guide and layout check prevent this beforehand |
| **Burn-in protection** | every 10 min the whole content shifts by 2 px in a cycle of four positions (as kiosk mode, through `useWallDisplay` on the presentation root). Additionally the outer 2 px are kept free of content |
| Keeping the screen awake | requested through the Screen Wake Lock API. Over plain HTTP the browser does not offer it (G2): the control pill then shows once, for 8 s, "The browser can keep the display awake only over HTTPS. Disable sleep on the display itself." |
| Critical alert | a 40 px banner at the top (`crit-bg`, 16 px text, icon), and affected widgets get `--cc-glow-crit` (selector change in §10.1). During rotation the dashboard that contains the affected widget is **not** forced; the banner is global. No sound |
| Connection lost | the app banner is hidden; instead a small pill at the bottom right: `wifi-off` "Disconnected · retrying" in `warn-text`. Live widgets become stale (DS §6.20). After reconnection the pill reads "Reconnected" for 2 s |
| Session expired | presentation ends and the sign-in page appears; after sign-in the presentation URL resumes |
| Draft | started from the editor, presentation shows the draft and the control pill carries a tag "Draft". Started anywhere else, it shows the saved version |
| Unavailable widgets | shown exactly as elsewhere (hatched block), sized for distance |
| Toasts | not shown while presenting (a wall display has no reader for them); they are dropped, not queued. Critical alerts use the banner; connection problems use the pill |
| Layers (DS §4.6, no free z values) | clock overlay and progress line: `sticky` · control pill, hint and connection pill: `statusbar` (the status bar is not rendered in this mode) · alert banner: `banner` · "Enter fullscreen" and rotation popovers: `popover` |

---

## 11. Saving, undo and versions

### 11.1 Model: draft and saved version

- Every edit changes a **draft**. The draft is stored automatically. Viewers, the default view and wall displays show the **saved version** until **Save** is pressed.
- This gives autosave and deliberate publishing at the same time: nobody sees a half-arranged wall, and nothing is lost when the tab closes.

**Save state indicator** (toolbar, fixed place, 176 px, two lines; `aria-live="polite"` only on change of state):

| State | Icon | Line 1 | Line 2 | When |
|---|---|---|---|---|
| **Saved** | `check` in `ok-text` | Saved | `16:02:11` | draft equals the saved version |
| **Unsaved changes** | hollow accent ring | Unsaved changes | `draft kept 16:19:40` | draft differs; the draft itself is stored on the server |
| **Saving…** | spinning `loader` (static with reduced motion) | Saving… | – | Save pressed, or the draft is being stored (then line 1 stays "Unsaved changes" and line 2 reads "storing draft…") |
| **Offline – kept locally** | `cloud-off` in `warn-text` | Offline – kept locally | `retrying in 8 s` | the server cannot be reached; the draft is mirrored in this browser. Click retries now |
| Save failed | `unplug` in `crit-text` | Could not save | reason in short | server answered with an error. Click opens a popover with the technical line and "Try again" |
| Changed elsewhere | `git-compare` in `warn-text` | Changed elsewhere | `16:20 · resolve` | see §11.5 |

The tooltip always gives the full sentence, for example "Draft stored on the server at 16:19:40. Viewers still see the version saved at 16:02."

### 11.2 Autosave, manual save, undo and redo

| Mechanism | Behaviour |
|---|---|
| Local mirror | every change is written to the editor store (a module-level store, G4). The store is mirrored to `localStorage` **when input rests**: on pointer release, or after 300 ms without a change; never on every frame of a drag. Key: `ucc.cd.draft.<user id>.<dashboard id>`, so two users of one browser never see each other's drafts. The mirror holds the document without the image (the image is an asset reference). It survives a reload, a language switch, a session expiry and a crashed tab. **The mirror is the guarantee that nothing is lost** |
| **Autosave (draft)** | debounced: 1.5 s after the last change, at the latest 10 s after the first unsaved change, and when the tab is hidden or closed. The request on close is `fetch` with `keepalive`, which browsers cap at 64 KiB for all pending keepalive bodies: it is **best effort**. A larger draft is not sent on close at all; the local mirror keeps it and it is stored at the next visit (§11.5). Autosave writes no audit entry; only discrete actions do (save, delete, restore, import, set default) |
| **Manual save** | `Ctrl+S` or **Save**: the draft becomes the saved version; a version entry is created (§11.4). Toast "Saved ‘Main Overview’". Disabled when there is nothing to save |
| **Undo / redo** | at least 100 steps per dashboard for the editing session, kept across mode switches and Preview. One user action = one step: a drag, a resize, a paste, a preset, a column change, a "Reset to template". Continuous input (slider drag, colour drag, typing) coalesces into one step after 500 ms of rest. Selection changes are not steps. After undo, the affected widget is selected and scrolled into view. Steps are stored with **structural sharing** (immutable updates; a step keeps only the changed branches), never as 100 full copies of the document. **Lifetime:** the stack lives in the module store, not in the component. It survives a remount of the editor (a language switch remounts the router; an expired session shows the sign-in page and returns). It is cleared only by an **explicit exit**: a navigation that passed the leave guard (§11.5), "Back", or closing the tab. It is not cleared by saving |
| Step names | every step has a plain name used in tooltips and the History popover: "Move ‘Traffic History’", "Resize ‘CPU Usage’ to 4 × 2", "Apply preset ‘Aurora’", "Change line thickness" |

### 11.3 Discard

**Discard** (toolbar) returns to the saved version. It asks in a `ConfirmDialog` because it removes the draft: title "Discard unsaved changes?", facts "14 changes since 16:02" and "The saved version stays as it is", action "Discard changes" (danger), focus on "Cancel". After discarding, a toast offers "Undo" for 10 s (the draft is restored).

### 11.4 Restore a previous saved version

History popover › tab **Saved versions**: the last **10** saved versions of the dashboard, newest first. Row: time ("Today 16:02", "12 Dec 09:14"), widget count, a 48 × 27 px blueprint, and the cause when it was automatic ("Before import", "Before reset to template"). **Clicking** a row previews it on the canvas (read-only, banner "Preview of the version from 12 Dec 09:14 · Restore · Close"; `Esc` closes). Hovering does nothing: a hover preview would swap the whole canvas and open new data subscriptions for every row the pointer crosses. **Restore** loads that version **as the draft** (one undo step); nothing is overwritten until Save. Older versions are pruned automatically; the popover footer says "The 10 most recent versions are kept."

### 11.5 Leave-page guard and conflicts

**Revisions, not clocks.** Every dashboard has a `savedRev` (increases with each Save) and a `draftRev` (increases with each stored draft). The local mirror records the `savedRev` it is based on and its own `draftRev`. All decisions below compare these numbers; times are shown for orientation only, because the clocks of browser and server may differ.

**The guard.** The app uses a data router, so the in-app guard is react-router's `useBlocker`. It blocks when the editor has unsaved changes **and** the navigation leaves the editor: another path, another dashboard (`d` changes), or `mode=edit` is removed. It does **not** block changes inside the editor's own URL: adding or removing `present=1` (Present with the draft and the return from it) and `range`. A remount without navigation (language switch, sign-in page) is not leaving and triggers nothing.

| Situation | Behaviour |
|---|---|
| In-app navigation away from the editor with unsaved changes | a dialog with **three** buttons (§16.2): "Leave with unsaved changes?" · "The draft is kept and can be continued later. Viewers keep seeing the saved version." · **Save and leave** (primary) · **Leave, keep draft** (secondary) · Cancel (focus) |
| Closing or reloading the tab | the browser's own prompt is requested **only** while the draft is not yet stored on the server (states "storing draft…", "Offline – kept locally", "Could not save"). When the draft is safe, no prompt: nothing can be lost |
| Returning to a dashboard with a draft | the editor opens with the draft, state "Unsaved changes", and a toast "Continuing the draft from 16:19" with "Discard draft" |
| The local mirror is ahead of the server (same `savedRev`, higher `draftRev`; after offline work or a close with a large draft) | when nothing else changed the mirror is simply stored. If the server's draft was changed from another browser in between (its `draftRev` is not the one the mirror started from): one inline bar above the canvas: "A draft from this browser (16:31) differs from the stored one. · Use this draft · Use stored draft" |
| The dashboard was saved in another tab or on another device while this draft was open (the server's `savedRev` is higher than the one the draft is based on) | state "Changed elsewhere". Inline bar above the canvas: "‘Main Overview’ was saved elsewhere at 16:20. · **Keep my draft** (my next save replaces it) · **Load the saved version** (my draft is discarded, undoable) · **Save mine as a copy**" (new ids, §2.3). No silent overwrite. Detected by the revision poll and, in the same browser, at once through the `BroadcastChannel` (§4) |
| Session expired while editing | after sign-in the editor reopens the same dashboard with the store's draft and its undo stack; if the page was reloaded, with the local mirror |

## 12. Import and export

### 12.1 Export

Card menu, view-mode `⋯`, editor `⋯`: **Export JSON** downloads `ucc-dashboard-<name-slug>-<yyyy-mm-dd>.json` immediately (no dialog, toast "Exported ‘NOC Wall’ · 18.4 KiB"). The file contains the **saved version**: name, sections, widgets and groups with settings, all device layouts, the design, a background image embedded as a data URL, the default time range, the presentation settings, and a format marker with a version number. It contains no values, no history, no credentials and no user information. With an unsaved draft the toast adds "The draft is not included."

Copying to the system clipboard is not offered (not available over plain HTTP, G2).

### 12.2 Import

1. **Import** opens the file chooser; alternatively a `.json` file is dropped anywhere on the management screen (drop zone, §3.4).
2. The file is read and checked in the browser, then checked again by the server (import route with its own body limit, §2.3). It is treated as **data only**: no script, HTML, style sheet or external address inside it is ever executed, rendered or loaded. Unknown fields are ignored. Every id in the file is replaced by a new one and references are remapped (§2.3); ids from a file never reach the database.
3. The result is shown **inline** as the "Import review" panel at the top of the management screen (see mockup), never as a modal:

```
┌▌IMPORT REVIEW  [⚠ 2 warnings] [ⓘ 1 adjusted]   widgets[6].type           Unknown widget type "net.packetloss". It is kept as …   [Import as new dashboard]
│ [▯] Network Monitoring                         widgets[3].data.interface  Interface "bond0" does not exist on this server. …       [Cancel]
│     network-wall.json · 18.4 KiB · format v1   design.background.image    Removed: the background image is above the 1 MiB limit.
│ 14 widgets · 3 sections · theme Cyber Blue     Imported files are read as data only. Scripts, HTML and external addresses …
```

- Left: file name, size, format version, the dashboard's name, counts, theme, device layouts.
- Middle: the **issue list**. One row per issue: severity icon with its shape, the **location in the file** in mono (`widgets[6].type`), and one sentence that says what is wrong and **what will happen**. At most 6 rows, then "Show all 14".
- Right: **Import as new dashboard** (primary) and Cancel. An import never replaces an existing dashboard; a name that exists gets a number.
- The panel's left edge is `ok`, `warn` or `crit` according to the highest severity.

| Severity | Meaning | Examples (text shown) |
|---|---|---|
| **Error** (blocks; the button is disabled and reads "Cannot import") | the file cannot be used | "This is not a JSON file. Line 41: unexpected end of file." · "This JSON file is not a dashboard export (no dashboard format marker)." · "This export was created by a newer version (format v3). This server reads up to v1. Update the Command Center." · "The file is 1712 KiB. The limit is 1536 KiB." · "The dashboard is 231 KiB after reading. The limit is 192 KiB. Remove widgets or shorten texts and export again." (a file can pass the file check and still exceed the document limit after normalisation) · "`widgets` is missing or not a list." · "The dashboard has 84 widgets. The limit is 60." |
| **Warning** (import possible) | something will differ on this server | "Unknown widget type "x". It is kept as a placeholder and can be replaced in the editor." · "Interface / container / disk "x" does not exist on this server. The widget will use <fallback> / shows ‘Not found’." · "‘GPU Fan Speed’ has no data source on this server and will show as unavailable." · "Link target dashboard not found; the widget links to its default area." · "‘Top Countries’ cannot show 6 h. It will show 24 h." |
| **Adjusted** (info) | a value was corrected automatically | "`w` was 0 and was set to the minimum 2." · "Colour "blue" is not a hex value; the theme colour is used." · "Removed: the background image is above the 1 MiB limit." · "The focal point of the background image was incomplete and was removed; the anchor position applies." · "Removed: an external image address is not allowed." · "Removed: the background image is not a JPEG, PNG or WebP image." · "Text shortened to 4,000 characters." · "A link in ‘Notes’ uses an unsupported address and is shown as text." · "A group inside a group was dissolved." |

After a successful import: the new card appears first in the grid with one flash, toast "Imported ‘Network Monitoring’" with "Edit". An **unknown widget** is a placeholder on the canvas: dashed frame, `puzzle` icon, "Unknown widget ‘net.packetloss’", buttons "Replace …" and "Remove"; its data is preserved on re-export.

---

## 13. Accessibility

- **Everything is possible without a pointer.** Adding (library `Enter`), moving, resizing, reordering, grouping, hiding and deleting have keyboard paths (§5.4.4, §5.7). The Outline is a complete non-spatial alternative to the canvas.
- **Semantics:** toolbar `role="toolbar"` with roving tabindex; library and properties are `aside` with `aria-label`; the canvas is `role="application"` with `aria-label="Dashboard canvas"` and `aria-roledescription="layout editor"`; each widget on it is a focusable `group` named "<title>, <type>, column 1 to 7, row 1 to 5, section Network"; selection uses `aria-selected`. The Outline is a `tree`. Colour popover, menus and selects follow the listbox / menu / dialog patterns with focus return.
- **Announcements** (`aria-live="polite"`, one shared region): "Grabbed Traffic History. Use arrow keys to move, Space to drop, Escape to cancel." · "Moved to column 6, row 3." · "Resized to 7 by 5." · "Dropped." · "Removed Traffic History. Undo available." · "Preset Aurora applied." · save state changes. Live values are never announced (DS §13).
- **Focus:** the standard focus ring. Selection (accent outline) and focus (ring) are visually different and can sit on different widgets. `F6` cycles the regions; `Tab` walks the widgets and leaves the canvas at its ends, so the canvas is not a keyboard trap. After removing a widget, focus moves to the next widget in reading order. Keys that are canvas commands (`Space`, `Enter`, arrows) call `preventDefault` so a focused button or the page does not also react.
- **Targets:** handles are 9 px visually with a 24 px hit area (44 px under `pointer: coarse`); action-bar buttons 26 px (44 px coarse).
- **Colour independence:** selection is outline plus handles; drop validity is colour plus icon plus tag text; "Auto" vs "Custom" is a text tag vs a dot with a tooltip and an accessible name; modified settings have the dot and the accessible label "modified".
- **User themes and contrast:** the contrast check (§8.2) and the contrast pill in the colour popover warn below 4.5 : 1 (text) and 3 : 1 (marks). "High Contrast" is a one-click accessible preset. Editor chrome always uses app tokens, never the dashboard theme, and is not scaled with the canvas, so the editor stays legible whatever the user designs and at every zoom level. This is guaranteed by construction: the chrome layer lies outside the themed and scaled element (§5.4.3).
- **Motion and transparency:** all editor animations respect the motion setting (§14); glass on the control pill follows the transparency setting; see-through widget and section surfaces and their frosted glass (§8.5) render opaque and unblurred under the app's "Reduce transparency" setting (not under the operating system's preference, see §8.5).
- **Presentation:** the hint and the control pill are reachable by keyboard (any key shows the pill and focuses it); `Esc` always exits.
- **Charts** keep `role="img"` with a text summary and "Show as table" (DS §13) in view mode.
- **Zoom:** the editor works at 200 % browser zoom; below 1024 px effective width it switches to overlay panels as in §5.1.

---

## 14. Motion

Tokens and limits of DS §9 apply. Only `transform`, `opacity` and colours animate; there is no layout animation and no exception to this rule.

| Occasion | Animation |
|---|---|
| Enter the editor | toolbar and panels slide in 8 px with opacity, `dur-3`, `ease-out`. The sheet appears at its zoom level without animation. Widgets do not re-enter |
| Hover outline, handles, action bar | opacity `dur-1` |
| Lift on drag | scale 1 → 1.02 and shadow, `dur-2`, on the inner wrapper of the grid item (the item's own `transform` belongs to the grid library) |
| Widgets giving way · drop settle | `dur-2`, `ease-out`. No overshoot |
| Drop-target block | moves between cells without animation (it must feel exact); appears with opacity `dur-1` |
| Grid overlay | opacity `dur-2` |
| Added / duplicated / pasted widget | opacity 0 → 1 and scale 0.98 → 1 in `dur-3`, then one outline flash of 600 ms |
| Removed widget | opacity → 0 and scale → 0.98 in `dur-2` (`ease-in`), neighbours close up in `dur-2` |
| Undo / redo | affected widgets move to their state in `dur-2`; properties change without animation |
| Preset or design change | colours cross-fade `dur-3`; radius, spacing and gap change at once. Canvas-drawn charts take the new colours on commit (§6.2) |
| Device switch | the sheet cross-fades to the other device layout in `dur-3` (opacity only); width and widget positions change at once underneath |
| Zoom | immediate, around the pointer or the sheet centre (CSS `zoom` is a layout property and is not animated) |
| Panel collapse | the panel slides out with `transform` in `dur-3`; the canvas takes its new width once, after the slide, without animation |
| Preview on / off | chrome fades `dur-2` |
| Save state | icon and text cross-fade `dur-2`; "Saved" gets one `cc-value-flash` |
| Presentation: rotation | cross-fade `dur-4`; progress line linear over the interval |
| Presentation: control pill | opacity and 8 px from below, `dur-3`; hides in half the time |

**Reduced motion:** everything above becomes immediate. Dragging still follows the pointer (that is input, not animation); widgets giving way jump; rotation is a hard cut; the progress line advances in steps of one second.

---

## 15. Microcopy

English is the source; German follows through the dictionaries. All strings of this feature go into a new dictionary file `i18n/de/dashboards.ts`. Tone rules of DS §12.1 apply: factual, no exclamation marks, buttons are verbs, the user is not addressed ("the draft", not "your draft"). `<…>` are placeholders.

What is translated and what is not: widget type names, variant and setting labels, template sentences, preset character lines and all messages are translated. Navigation name, **template names and preset names stay English** in every locale (DS §12.1). A widget title that the user has not edited is stored as *unset* and renders the translated type name; names and titles typed by the user, and names given to a dashboard at creation, are user data and never translated.

| Place | Text |
|---|---|
| Sidebar · palette | Custom Dashboard |
| Management: title · sub-line | Custom Dashboard · "<n> dashboards · default ‘<name>’ · last change <time>" |
| Management: buttons | New dashboard · Import · Open · Edit · Present |
| Management: sections | Dashboards · Start from a template |
| Template sentence | A template is a starting point. Every widget, colour and position can be changed afterwards. |
| Template availability | all available · <n> unavailable · checking … |
| Blank | Blank dashboard · name of the created dashboard: New dashboard |
| Card menu | Edit · Rename · Duplicate · Set as default · Export JSON · Reset to template · Delete … |
| Card pills | Default · Unsaved draft · In rotation · <n> unavailable sources · Mobile custom |
| No dashboards | No dashboards yet · Pick a template below or start blank. |
| Duplicate toast | Duplicated as ‘<name> copy’ · Open |
| Default toast | ‘<name>’ is now the default |
| Delete dialog | Delete dashboard ‘<name>’? · The dashboard, its draft and its <n> saved versions are removed. · Delete · Cancel |
| Delete toast | Deleted ‘<name>’ · Undo |
| Rename errors | Enter a name. · A dashboard named ‘<name>’ already exists. |
| View: draft notice | This dashboard has an unsaved draft from <time> · Continue editing · Discard draft |
| Toolbar modes | Build · Design |
| Devices | Desktop · Tablet · Mobile · tag "Auto" · tooltip "Derived from Desktop" / "Custom layout" |
| Zoom | Fit · 50% · 75% · 100% · 125% |
| Save state | Saved · Saving… · Unsaved changes · Offline – kept locally · Could not save · Changed elsewhere |
| Save state, second line | <time> · draft kept <time> · storing draft… · retrying in <n> s |
| Save tooltip | Draft stored on the server at <time>. Viewers still see the version saved at <time>. |
| Toolbar buttons | Discard · Preview · Present · Save |
| Preview pill | Preview · Back to editing |
| Library tabs | Widgets · Outline |
| Library search | Search <n> widgets … |
| Library filter | Available on this server only |
| Library group | Not available on this server · <n> |
| Library tile notes | on canvas · No data source · Not collected yet · integrated GPU only · = CPU package · counters only |
| Library footer | Drag to the canvas or press Enter · (coarse pointer) Tap a widget to add it |
| Library no result | No widget matches ‘<query>’ · Clear search |
| Canvas empty | Drag a widget here · or press / and pick one from the library · Start from a template instead |
| Empty section | Empty section · drop a widget here |
| Drop hints | col <x> · row <y> · No room here · New section |
| Size hints | <w> × <h> · min <w> × <h> · <n> columns max |
| Selection | <n> selected · Esc clears |
| Action bar tooltips | Move · Duplicate · Visible on · More · Remove |
| Remove toast | Removed ‘<title>’ · Undo |
| Section delete | Delete section and its <n> widgets? · Delete · Keep widgets · Cancel |
| Group label placeholder | Group name |
| Properties: no selection | Dashboard |
| Properties tabs | General · Appearance · Data · Visualization |
| Frame strip | X · Y · W · H · Visible on |
| Common values | Theme · Auto · Mixed · None · Custom |
| Reset | Reset to default · Reset widget to defaults · Reset to theme |
| Source footer | Source: <source> · active · <interval> / · not provided / · not responding |
| Unavailable widget | Data source not provided · <reason sentence> · Instead: <alternative> |
| Unavailable reasons (generic, §6.5) | The Command Center does not collect video memory yet. · The Command Center does not collect GPU power yet. · The Command Center does not collect GPU fan speed yet. · No GPU is reported by the host. · Passed through to VM <name>. · No temperature sensor is reported for this GPU. · No Geo-IP database loaded. · No proxy access log is configured. · Traffic volume is not recorded on this server. |
| Range pill | <range> · This widget cannot show <range>. It shows <range>. |
| Limited history | No history is recorded for swap / buffers. · No history for this name. · Container events since <time> |
| Unavailable pill | No data source |
| Unavailable counter | <n> unavailable sources |
| Colour popover | Theme colours · follow the theme · Custom · fixed, ignores the theme · Recent · Contrast <ratio> : 1 · Low contrast <ratio> : 1 |
| Colour error | Use a hex value such as #4FD8EB. |
| Design tabs | Theme · Style · Layout · Background |
| Preset applied | Preset ‘<name>’ applied · Undo |
| Preset overrides | <n> widgets keep their own colours · Reset them |
| Preset edited | <name> · edited · Reset style to preset |
| Background image | Choose image · Replace image · PNG, JPEG or WebP · stored up to 1 MiB · <size> of 1 MiB · Image is too large after compression (<size>). Use a smaller or simpler image. · Blur <n> px · choose the image again to change · Remove image |
| Device notice | <Device> layout is now custom. Desktop edits no longer rearrange it. · Reset to auto |
| Device reset | Reset <Device> to the automatic layout? · Reset · Cancel |
| New on device | New on <Device> |
| Hidden everywhere | ‘<title>’ is hidden on every device · Show on Desktop |
| Phone editor notice | Free placement needs a larger screen. Order, height and visibility can be edited here. |
| Discard dialog | Discard unsaved changes? · <n> changes since <time> · The saved version stays as it is. · Discard changes · Cancel |
| Leave dialog | Leave with unsaved changes? · The draft is kept and can be continued later. Viewers keep seeing the saved version. · Save and leave · Leave, keep draft · Cancel |
| Draft resumed | Continuing the draft from <time> · Discard draft |
| Conflict bar | ‘<name>’ was saved elsewhere at <time>. · Keep my draft · Load the saved version · Save mine as a copy |
| Local draft bar | A draft from this browser (<time>) differs from the stored one. · Use this draft · Use stored draft |
| Versions | Saved versions · Restore · Preview of the version from <time> · The 10 most recent versions are kept. · Before import · Before reset to template |
| History | This session · Undo: <step> · Redo: <step> · Nothing to undo |
| Save toast | Saved ‘<name>’ |
| Export toast | Exported ‘<name>’ · <size> · The draft is not included. |
| Import: drop zone | Drop a dashboard file to import · .json, up to 1.5 MiB |
| Import: panel | Import review · <n> warnings · <n> adjusted · Import as new dashboard · Cannot import · Cancel |
| Import: safety sentence | Imported files are read as data only. Scripts, HTML and external addresses in a file are never executed or loaded. |
| Import: toast | Imported ‘<name>’ · Edit |
| Unknown widget | Unknown widget ‘<type>’ · Replace … · Remove |
| Presentation: hint | Press Esc to exit · move the pointer for controls |
| Presentation: pill | Previous · Pause rotation · Resume rotation · Next · Next: <name> in <n> s · Exit · Enter fullscreen · Draft |
| Size scale fallback note | Applies in presentation mode |
| Toolbar range | Range · <range> |
| Presentation: rotation popover | Rotation · Dashboards · Interval · Start rotation |
| Presentation: wake lock | The browser can keep the display awake only over HTTPS. Disable sleep on the display itself. |
| Presentation: below edge | Part of this dashboard is below the screen edge. |
| Presentation: connection | Disconnected · retrying · Reconnected |
| Limits | Many live widgets can slow down older devices. · A dashboard can hold up to 60 widgets. |

---

## 16. Constraints and required code changes

### 16.1 Constraints this design honours

| Constraint | Design answer |
|---|---|
| G1 separate storage | dashboards are their own objects with draft, saved version and versions; nothing is stored in the Overview layout |
| G2 no secure context | no clipboard export (file download and upload), internal clipboard for copy / paste, ids from `crypto.getRandomValues`, asset hashes computed by the server, wake-lock notice in presentation mode, fullscreen through the Fullscreen API |
| G3 global shortcuts | one capture-phase hook with four scopes, a modal registry check, suppression of shell keys in editor and presentation, non-modal panels at every width from 640 px, `Esc` never leaves the editor (§5.7) |
| G4 remounts and logout | dashboard and mode are query parameters; draft and undo stack live in a module-level store with a local mirror; "leaving" is an explicit exit; `useBlocker` guard (§11.2, §11.5) |
| G5 freshness | scheduled refetch for long ranges, shared requests, pause switched off in presentation (§6.4, §10) |
| G6 bindable values | Information Card and Status Indicator offer a fixed, curated list |
| G7 grid | fixed columns per device, per-section grids, groups as nested grids, scaled position strategy, chrome layer outside the grid |
| G8 kiosk keeps the status bar | presentation mode is its own chrome-free shell state, not kiosk; shared wall-display hook |
| G9 drill-down | inert in the editor, in Preview and in presentation (`navigable` off); active in view mode only |
| G10 CSP | background image as a same-origin asset (data URL only inside export files), no external addresses, no iframe widget, Markdown through a tokenizer that emits React nodes with a scheme allow-list, user strings escaped in chart tooltips |
| G11 unknown types | unknown widgets are kept as placeholders (import, older clients) |
| G12 import plumbing | browser-side read and validation, per-route body limits, limits stated in the interface in KiB |
| G13 no cross-tab sync | revision poll every 30 s, `BroadcastChannel` inside one browser, "Changed elsewhere" state |
| ECharts modules | gauges use the existing `Ring`; only the Donut variant needs the pie module |
| Hex-only chart colours | themes and custom colours are stored as hex / `rgb()`; derived values are computed to concrete strings; other notations are rejected in the picker and adjusted on import |

### 16.2 Code changes outside the feature folder

Acceptance depends on these changes to existing code. None of them changes the look of existing pages.

| Where | Change |
|---|---|
| `styles/tokens.css` | dark block selector `:root, [data-theme="dark"]` (§6.2) |
| `styles/app.css` | `html[data-cd-present]` root size rule; critical-glow selector extended for presentation (§10.1) |
| `lib/series.ts` and chart components | `ChartThemeProvider` / `useChartTheme()`; `seriesColor(value, theme)`; `Sparkline`, world map and stacked bars read the scoped theme (§6.2). `RANGE_OPTIONS` gains 6 h (§6.4) |
| `useHistory` | returns the maximum per bucket in addition to the average (§7.6) |
| `shell/Layout.tsx` | state `presenting` (hides Statusbar, Sidebar, BottomBar, ConnectionBanner, main padding); `sidebarOverride` checked before the `Ctrl+B` handling and never persisted; nothing else in its key handling changes |
| kiosk code | pointer hiding, burn-in shift and wake lock move into `useWallDisplay(rootRef, active)` |
| `shell/nav.ts`, `NavItem`, Sidebar | the new entry with key `D`; a **badge slot** on `NavItem` for the unsaved-draft dot; shell-level summary fetch (§2.1) |
| `components/ui/overlay.tsx` | export `isModalOpen()` (registry of mounted modals). **`toast()`**: optional action button (Undo, Open, Edit, Reset them, Discard draft), optional duration, and hold while hovered or focused (needed for the 10 s undo toasts). **`ConfirmDialog`**: an optional secondary action, so a dialog can have three buttons (Leave dialog, §11.5) |
| `Panel`, `KpiTile` | read a **frame context**: title (unset / text / empty), description, header mode Shown / Compact / Hidden, icon, value size, title style, and the place of the live dot when the header is hidden. Without a context they render as today |
| `Tip` | optional portal container from context, so tooltips of dashboard content render inside the dashboard root (§6.1) |
| Widgets reused from Overview | the `editing` flag is split into `interactive` and `navigable` (§6.1); absolute row thresholds checked (§7.1) |
| Server | routes for dashboards, drafts, versions, summary, `rev`, assets, import, each with its `bodyLimit` (§2.3); soft delete and asset purge in `maintain()`; audit entries for discrete actions only |
| `i18n/de/dashboards.ts` | new dictionary file with every string of this feature |
| `design-system.md` | the updates listed in §2.1 |

### 16.3 New components and the repository check

**New shared primitives** (to live in `components/ui`, tokens only): `Slider`, `Stepper`, `ColorField` with `ColorPopover`, `Select`, `FontSelect`, `IconPicker`, `SpacingControl`, `ThresholdPair`, `PropSection`, `PropRow`, `Menu`, `Popover` (non-modal). **Feature components:** `DashboardRenderer`, `DashboardCard` with `Blueprint`, `EditorToolbar`, `WidgetLibrary`, `Outline`, `Canvas` with `ChromeLayer`, `PropertiesPanel`, `ThemePresets`, `ImportReview`, `PresentationShell` with `ControlPill`. **Feature logic:** `deriveTheme`, `resolveAvailability`, `useDashboardKeys`, `newId`, the Markdown tokenizer.

**Repository check (`check.mjs`).** It fails on quoted hex colour literals in `web/src/**/*.ts(x)`. Consequences: preset values live in `presets.json`, raised status values in the feature's `.css` file (§8.3); template files are `.json`; `deriveTheme` computes colours from numbers and contains no colour literal (its two inks are read from the base token set); the example value in the colour error message exists only inside the translated sentence; no `placeholder` attribute holds a hex value.

---

## 17. Acceptance against this design

Every item must be answered with yes.

**Navigation and management**
- [ ] "Custom Dashboard" is in the sidebar below Overview with the key `D`; the key is listed in the help dialog; the `design-system.md` updates of §2.1 are made.
- [ ] Create from each of the eight starting points; each template produces exactly the widgets, positions, preset and column count of §3.5. Rename inline, duplicate, delete with confirmation and undo (also after a reload within the undo window), set default, switch, import, export and the three resets work as in §3.
- [ ] Creating a dashboard opens the editor without a dialog.
- [ ] Card thumbnails are blueprints in the dashboard's own colours; unavailable widgets are hatched in them.

**Editor**
- [ ] Library 288 px, properties 320 px, toolbar 48 px; the panels are non-modal at every width from 640 px (no `role="dialog"`, no focus trap); the app sidebar is collapsed while editing and the stored sidebar preference is unchanged afterwards.
- [ ] The canvas renders the real widgets with live data; Preview hides all chrome, tooltips and legends work in it, and no click in it leaves the editor.
- [ ] Editor chrome keeps app colours and its size on a light dashboard inside the dark app, on a dark dashboard inside the light app, and at 50 % zoom.
- [ ] Hover, selected, multi-selected, dragging, resizing, drop target, invalid drop, locked and hidden states match §5.4.2; the grid overlay and the ruler highlight appear while dragging.
- [ ] Minimum sizes cannot be undercut; the size tag says so. At 24 columns the minimum of a widget is twice its 12-column minimum.
- [ ] Sections can be added, renamed in place, reordered, collapsed and deleted without a modal; groups show an owner bracket, move as one, can be entered, and survive a device switch and an export / import round trip.
- [ ] No native select, native colour input or browser dialog appears anywhere.
- [ ] Every setting applies immediately; modified settings carry the reset dot.
- [ ] All shortcuts of §5.7 work in their scopes; digits, `P`, `T` and `Shift+T` do nothing harmful in the editor (no navigation, no app-theme switch); `Esc` never leaves the editor; shortcuts are inactive while typing and while a dialog is open (with the delete dialog open, `Esc` closes the dialog and `Del` removes nothing); AltGr combinations type their character.
- [ ] With a touch screen a widget is added by tap, moved by the action-bar grip and resized by the handles, and the canvas scrolls with one finger.

**Widgets and data**
- [ ] All 51 widgets of §7 exist with their variants and settings.
- [ ] VRAM Usage, GPU Power Consumption and GPU Fan Speed are listed under "Not available on this server" and show the hatched unavailable state with a generic reason when placed; no reason sentence in the code names a particular server's hardware; GPU Temperature shows "= CPU package" where it substitutes.
- [ ] On a fresh load no widget shows the unavailable block before the source list has answered (skeleton first).
- [ ] A widget set to "Dashboard" always has a defined range, in the editor and in presentation too; a widget that cannot show the dashboard range shows the nearest supported range and a range pill.
- [ ] No widget ever shows an invented value, `0` for "unknown", or sample data.
- [ ] Hatching cannot be recoloured or removed by any theme or widget setting; status colours are not offered in the colour popover.

**Design**
- [ ] The seven presets match the values of §8.3; applying one is a single undo step and keeps per-widget overrides.
- [ ] On a dashboard with a non-default preset every chart, sparkline, map marker and stacked bar uses the dashboard's colours, in the app's dark and light theme; two dashboards with different presets can be visible in one rotation cross-fade without sharing colours.
- [ ] A dark-base preset looks the same whether the app runs dark or light.
- [ ] The size scale changes the size of every element of the dashboard in view mode, editor and presentation (or, with the fallback of §6.3, in presentation, and the panel says so).
- [ ] `check.mjs` passes: no quoted hex literal of this feature is in a `.ts` / `.tsx` file.
- [ ] Colour roles, radius, shadow, spacing, typography, size scale, columns, width, alignment, section spacing and sidebar visibility can be changed and are live.
- [ ] A background image is stored as a same-origin asset, capped at 1 MiB (data-URL length) and placed by fit, focal point and zoom; an export file contains it with its placement; no external address can be entered.
- [ ] The contrast check warns and never blocks.

**Responsive**
- [ ] Tablet and Mobile are derived until edited; Mobile Auto is a single-column stack.
- [ ] After customising Mobile, moving and resizing on Desktop changes nothing on Mobile; a widget added on Desktop is appended and marked.
- [ ] Per-widget device visibility works from the frame strip, the action bar and the Outline.
- [ ] The editor is usable at 1024 px (overlay panels, all shortcuts active), on a tablet (sheets, grip drag) and offers the Arrange view on a phone.

**Presentation**
- [ ] No status bar, sidebar, bottom bar, page header, padding or banner is visible. Started by button or key, fullscreen is entered and `Esc` exits; started from a URL, it runs in the window, offers "Enter fullscreen", and `Esc` exits. Tooltips and the control pill are visible in fullscreen.
- [ ] Digits, `P`, `T` and `F` do not navigate, pause, switch the theme or toggle kiosk during a presentation.
- [ ] Rotation with interval, progress line, pause, previous and next works; the clock overlay is optional.
- [ ] Charts with long ranges refresh on their schedule; a presentation started while the app is paused shows live data, and the pause state is as before after exit.
- [ ] Burn-in shift is active; the wake-lock notice appears over plain HTTP.

**Saving**
- [ ] The save state is always visible in the same place and shows exactly one of: Saved · Saving… · Unsaved changes · Offline – kept locally (plus the two problem states).
- [ ] The draft survives reload, language switch and session expiry; the undo stack survives language switch and session expiry; viewers see the saved version until Save.
- [ ] Undo and redo cover every editing action including presets, column changes, resets and restores.
- [ ] Discard asks and can be undone; one of the last 10 saved versions can be previewed by click and restored.
- [ ] Leaving with unsaved changes offers "Save and leave" and "Leave, keep draft"; Present from the editor and the return from it do not prompt; the browser prompt appears only while the draft is not stored.
- [ ] A draft with a background image closed offline is complete at the next visit.

**Import and export**
- [ ] Export downloads a JSON file; import shows the inline review with location, explanation and consequence per issue; errors block, warnings and adjustments do not.
- [ ] Nothing in an imported file is executed, rendered as HTML or loaded from an external address; a Markdown link with a scheme other than http, https or mailto is shown as text.
- [ ] An imported or duplicated dashboard shares no id with its source; group membership, layouts and link targets still resolve.
- [ ] A file within the file limit whose document exceeds 192 KiB is rejected with the document-size message.

**Accessibility**
- [ ] Every editing operation has a keyboard path; drag and resize are announced; focus and selection are distinguishable.
- [ ] Editor chrome keeps its contrast regardless of the dashboard theme.
- [ ] `Tab` walks the widgets and leaves the canvas at its ends.

---

## Appendix A. Open verifications and backend prerequisites

**[verify] – confirm in a prototype first; the fallback is binding if the check fails**

| # | What | Where | Fallback |
|---|---|---|---|
| V1 | CSS `zoom` on the sheet with ECharts hit-testing and with `createScaledStrategy` | §6.3 | `transform: scale` for the editor zoom only; size scale effective in presentation only, stated in the Style tab |
| V2 | `GridTransferProvider` / `transferConfig` together with the scaled strategy and the library drop | §5.4.1 | no drag between sections; "Move to section ▸", cut and paste, Outline drag |
| V3 | free placement through `getCompactor(null, false, true)` | §5.4.1 | own compactor that only rejects overlaps |
| V4 | nested `GridLayout` inside a grid item (drag isolation between the group grid and the section grid) | §5.5 | members of a group are editable only through the Outline and the properties panel; the group still moves as one item |

**[backend] – not available today; the interface behaves as written until it exists**

| # | What | Affects | Until then |
|---|---|---|---|
| B1 | collectors for video memory, GPU power and GPU fan speed | VRAM Usage, GPU Power Consumption, GPU Fan Speed | state "Not collected", hatched |
| B2 | log statistics per category and time bucket | System Event Timeline variant "by category" | variant not offered |
| B3 | service as a field of security timeline rows | Failed Login Attempts filter by service | filter not offered |
| B4 | history for swap and buffers | RAM Usage, History variant | hatched legend entries |
| B5 | history of boots and parity runs | System Event Timeline markers | last boot and last parity check only |
| B6 | history of container state events | Recent Events backfill | container events since the dashboard was opened |

The server work that this feature itself needs (dashboard routes, body limits, soft delete, assets, summary, `rev`) is part of the feature and listed in §16.2.

---

## Appendix B. Review resolution

Resolution of the engineering review of this specification. "R" = required change, "S" = suggestion.

**Required changes – all applied**

| # | Topic | Resolution | Where |
|---|---|---|---|
| R1 | Size scale mechanism | px root font size in presentation, CSS `zoom` with the scaled strategy in view mode and editor, one combined factor, Fit-screen formula, fallback named | §6.3, §8.5, §9.1, §10.2 |
| R2 | Chart theme cache | scoped `ChartThemeProvider` resolved from the host element, keyed by design revision, recomputed per commit, used by `seriesColor` and Sparkline | §6.2 |
| R3 | Derived values | computed in TypeScript to concrete strings; alias tokens re-declared; mapping completed; heat ramp themed, temperature scale fixed | §8.2 |
| R4 | Dark set on a subtree | selector `:root, [data-theme="dark"]`, `data-theme` on the root; "Related files" amended | header, §6.2 |
| R5 | Editor chrome | chrome layer outside the themed and scaled element, positioned from measured rectangles | §5.4.3 |
| R6 | Keyboard | modal registry check, four scopes, shifted letters consumed, `Ctrl+B` as non-persistent override | §5.7, §4 |
| R7 | Presentation and fullscreen | fullscreen on the root element inside the gesture, URL start runs in the window, exit through `fullscreenchange`, F11 text corrected, pause handling, shell flag, shared hook, glow selector | §10.1, §10.2 |
| R8 | Template contents | table per template; name "Full Screen NOC Dashboard" | §3.5 |
| R9 | Availability | three widgets marked "not collected"; generic data-derived reasons; resolver table; state "Checking" | §5.3, §6.5, §7.2, §7.4 |
| R10 | Data promises | category variant and service filter removed; swap / buffers limited; ranges per widget with visible range pill; 6 h added; dashboard default range with controls in toolbar and Preview | §6.4, §7, §5.2 |
| R11 | Drill-down in Preview | inert; flags `interactive` / `navigable`; link target inert in presentation | §6.1, §5.2 |
| R12 | Overlay panels and sheets | non-modal from 640 px; added to the `Esc` order | §5.1, §5.7 |
| R13 | Touch | tap to add, move by grip, resize by handles | §5.1 |
| R14 | Grid library capabilities | groups as nested grids; transfer provider with fallback; scaled strategy; `Alt` + drag dropped; free placement marked for verification | §5.4.1, §5.5, §5.4.4 |
| R15 | Width scaling | minimum scales too; one rule used everywhere | §5.4.1, §8.6, §9.2, §9.4 |
| R16 | Size limits | KiB everywhere; limits aligned; per-route body limits; document-size import error; keepalive is best effort; image as asset | §2.3, §8.7, §11.2, §12.2 |
| R17 | Ids | `crypto.getRandomValues`; regeneration with remapping; link-target warning | §2.3, §12.2 |
| R18 | Markdown | scheme allow-list, `rel`, tokenizer to React nodes, "Adjusted" entry | §7.10, §12.2 |
| R19 | i18n | unset title renders the translated type name; names are user data after creation; template and preset names stay English; new dictionary file | §5.6.3, §3.5, §15 |
| R20 | Repository check | presets in `.json`, raised status values in `.css`, no hex placeholder | §8.3, §16.3 |
| R21 | Presets | Midnight Dark and Clean Light accents are neutral, High Contrast secondary is violet, hatch from the base set only; NOC secondary moved away from the info blue as well; mockup corrected | §8.2, §8.3, mockups |
| R22 | Existing components | toast action and duration, three-button dialog, frame context, nav badge | §16.2 |
| R23 | Leaving | explicit exit; store survives remounts; `useBlocker` with editor-internal exemptions | §11.2, §11.5 |

**Suggestions**

| # | Topic | Decision |
|---|---|---|
| S1 | Hysteresis, small-laptop note | applied (§4) |
| S2 | Themed root for the library hover preview | applied (§5.3) |
| S3 | One tooltip rule | applied: dashboard content follows the dashboard (§6.1) |
| S4 | Background image: pre-blur, no fixed attachment, WebP or JPEG (PNG for transparency) | applied (§8.7) |
| S5 | Mirror on rest, per user, small undo steps | applied (§11.2) |
| S6 | Revisions instead of clock times | applied (§11.5) |
| S7 | Revision endpoint, `BroadcastChannel` | applied (§4) |
| S8 | Server soft delete; audit only discrete actions | applied (§3.3, §11.2) |
| S9 | Shell-level summary | applied (§2.1) |
| S10 | Select instead of Segmented for more than four options | applied for time range and rotation interval. Desktop columns stay Segmented: four options |
| S11 | Layout animations | applied by removing both: panels slide with `transform`, the device switch cross-fades (§14) |
| S12 | Lift scale on an inner element | applied (§5.4.2, §14) |
| S13 | Card without nested controls | applied: stretched link (§3.2) |
| S14 | Tab scope, `Space` default, AltGr | applied (§5.7, §13) |
| S15 | Append topics and backfill | applied (§6.6) |
| S16 | History keys | applied (§6.6) |
| S17 | Peak line and peak value | applied: `useHistory` returns the maximum; Download Speed gets the documented sub-line "Peak in range" that the mockup shows (§7.6) |
| S18 | Container interfaces are polled | applied (§7.6) |
| S19 | "if present" | applied (§7.7) |
| S20 | Mockup: severities, 24 columns | applied: the mockup list holds errors only; the 24-column grid is stated in §3.5 |
| S21 | `design-system.md` updates | listed as part of the feature (§2.1) |
| S22 | Microcopy without address | applied (§15) |
| S23 | `/dashboards` with `kiosk=1` | applied: redirect to presentation (§2.2) |
| S24 | Toasts and layers in presentation | applied (§10.2) |
| S25 | Templates without never-available widgets | applied (§3.5) |
| S26 | Version preview by click | applied (§11.4) |
| S27 | Non-passive wheel listener | applied (§5.2) |
| S28 | Sizes independent of the Overview, row thresholds | applied (§7.1) |

**Declined or changed**

- R13 offered a custom long-press gate **or** the action-bar grip. Only the grip is specified. A long-press drag competes with the long press that opens the context menu and with scrolling; the grip is unambiguous and needs no custom gesture code.
- R16 "consider storing the image as a separate asset" was taken further than suggested: the data URL exists only in export files. The limit is still measured as data-URL length, as required.
- S10 is applied only where a control had more than four options.
