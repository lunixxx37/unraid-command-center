# Custom Dashboard

**Status: available, beta (since 0.2.0).**

The Custom Dashboard is a visual studio for building your own dashboards from 51 widgets. The Overview page shows how the server is doing in a layout the product chose. A custom dashboard shows what *you* want to watch, arranged the way you want, in your own colours. It is built for wall screens and second monitors as much as for the desk.

- Start from one of seven templates or from a blank sheet.
- Arrange widgets on a grid with drag and drop, in sections and groups, with separate layouts for desktop, tablet and mobile.
- Restyle the dashboard with seven theme presets or your own colours, spacing, fonts and background.
- Edits are stored as a draft automatically. Viewers and wall displays keep showing the saved version until you press **Save**.
- Show it full screen in presentation mode, optionally rotating through several dashboards.
- Export a dashboard as a JSON file and import it on another server.

Every widget shows real data from the same sources as the rest of the Command Center. A widget whose data source is missing on your server stays visible but is hatched and says why. It never shows invented values.

All names, addresses and values in this guide are examples (server `tower`, `192.168.1.x`).

## Contents

- [Overview](#overview)
- [Creating a dashboard](#creating-a-dashboard)
- [The editor](#the-editor)
- [Customising widgets](#customising-widgets)
- [Themes and Design mode](#themes-and-design-mode)
- [Saving, drafts and versions](#saving-drafts-and-versions)
- [Presentation mode](#presentation-mode)
- [Import and export](#import-and-export)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Widget catalogue](#widget-catalogue)
- [Limits](#limits)
- [Known limitations](#known-limitations)

## Overview

Open **Custom Dashboard** in the sidebar (first group, directly below Overview) or press `D`. On a phone it is the second entry in the "More" sheet.

| Screen | URL | What it shows |
|---|---|---|
| View | `/dashboards` or `/dashboards?d=<id>` | The default dashboard (or the one with id `<id>`) at real size inside the normal app. Without any dashboard you see the management screen |
| All dashboards | `/dashboards?view=all` | Cards of all your dashboards, the template gallery, import, and "Recently deleted" |
| Editor | `/dashboards?d=<id>&mode=edit` | Toolbar, widget library, canvas and properties panel |
| Presentation | `/dashboards?d=<id>&present=1` | The dashboard alone on the screen, optionally with `&rotate=1` |

View mode and presentation accept `&range=1h|6h|24h|7d|30d` to override the dashboard's default time range. The URL parameter `?kiosk=1` on a Custom Dashboard page, and kiosk mode switched on in the app, both redirect to presentation of the addressed or the default dashboard.

**View mode.** The page header shows the dashboard name. Click it to open the **switcher**: a searchable list of your dashboards with small blueprints, plus "All dashboards" and "New dashboard". On the right are the time-range switch (only when at least one widget follows the dashboard range), **Edit** (`E`), **Present** (`F`, with an arrow that opens the rotation settings) and `⋯` (Duplicate, Set as default, Export JSON, All dashboards). Widgets are fully interactive: tooltips, legends, zoom and the header arrow that opens the matching app page. When a dashboard has an unsaved draft, a slim notice offers "Continue editing" and "Discard draft". View mode always shows the **saved** version.

**Management screen.** Each dashboard is a card with a **blueprint** thumbnail drawn from its layout in its own colours (hatched blocks mark widgets without a data source), the widget count, the theme and when it was edited. Pills show *Default*, *Unsaved draft*, *In rotation*, the number of unavailable sources and custom device layouts. Cards can be searched, sorted (recently edited, name, created) and shown as a list. The card menu offers Edit, Rename (`F2` or double click), Duplicate, Set as default, Export JSON, Reset to template (for dashboards created from a template) and Delete.

Deleting asks for confirmation and shows an **Undo** toast for 10 seconds. After that the dashboard is still listed under **Recently deleted** at the bottom of the management screen and can be restored for 7 days.

Exactly one dashboard is the default as soon as one exists; `/dashboards` opens it.

## Creating a dashboard

Click **New dashboard** (it scrolls to the template row) and pick a template or **Blank dashboard**. The dashboard is created at once and the editor opens with the name selected for editing. There is no wizard and no naming dialog. The name is the template name, made unique ("Network Monitoring 2"); a blank dashboard is called "New dashboard".

Each template card shows a blueprint, the widget count and whether all widgets have a data source on this server ("all available", "3 unavailable", or "checking …" while the source list loads). Templates with unavailable widgets are still offered; those widgets show their unavailable state.

| Template | Preset | Columns | Default range | Widgets | Contents |
|---|---|---|---|---|---|
| Blank dashboard | Midnight Dark | 12 | 24 h | 0 | One section without a header |
| Main Overview | Midnight Dark | 12 | 24 h | 13 | CPU, RAM, throughput and containers at the top; traffic history and map; disks, temperatures, GPU, array, containers, events and critical errors |
| Network Monitoring | Cyber Blue | 12 | 24 h | 12 | Download, upload, connections, errors, traffic history and distribution, interfaces, connection table, map, incoming connections, top countries and IPs |
| Hardware Monitoring | Midnight Dark | 12 | 6 h | 14 | CPU, RAM, temperature, uptime, cores, load, GPU usage and temperature; disk usage, temperatures, SMART, I/O, array, storage overview |
| Security Dashboard | Midnight Dark | 12 | 24 h | 9 | Security situation and event list, failed logins, inbound map, top IPs and countries, incoming connections, critical errors, warning-level log stream |
| Docker Overview | Midnight Dark | 12 | 6 h | 9 | Container counts and status, host CPU and RAM, container CPU, RAM and network, running containers, container events |
| Minimal Dashboard | Minimal Dark | 12 | 24 h | 7 | Clock, CPU, RAM, throughput, storage, containers and a system status tile, with compact headers |
| Full Screen NOC Dashboard | NOC Command Center | 24 | 24 h | 14 | A title band with host name and status, clock, key figures, traffic history, map, errors, logins, disk temperatures and container problems, laid out to fit one 16 : 9 screen |

No template contains a widget whose data is never collected (VRAM, GPU power, GPU fan). Template and preset names are proper names and stay English in every language; section titles are translated once when the dashboard is created and are your data afterwards.

**Reset to template** (card menu or editor `⋯`) restores the template's widgets, layout and design as a draft. Nothing changes for viewers until you save, and the step can be undone. After saving, the replaced version is labelled "Before reset to template" in Saved versions.

## The editor

```
┌ toolbar: ‹ Name ★ │ Build | Design │ ↶ ↷ ⟲ │ Desktop · Tablet · Mobile │ Fit ▾ │ ▦ │ Range │ save state │ Discard │ Preview │ Present │ Save │ ⋯ ┐
├ LIBRARY ─────────┬ ruler ───────────────────────────────────────────────────────────┬ PROPERTIES ──────────┤
│ Widgets | Outline│ the dashboard sheet with live widgets                             │ header · frame strip │
│ search, chips    │                                                                   │ tabs                 │
│ tiles            │ canvas footer: device · columns · width · counts · hints          │ source footer        │
└──────────────────┴───────────────────────────────────────────────────────────────────┴──────────────────────┘
```

The canvas is the real dashboard: the same widgets, theme and live data as in view mode. Editor chrome (selection outlines, handles, tags, menus) is drawn on a separate layer in the app's own colours and stays the same size at every zoom level, so it is always legible, whatever theme the dashboard uses. While editing, widget content does not react to clicks; use **Preview** (`V`) to try tooltips, legends and chart zoom. Links never leave the editor.

The app sidebar is collapsed while the editor is open. Your stored sidebar preference is not changed.

**Window sizes.** From 1440 px the library (288 px) and properties panel (320 px) sit beside the canvas. From 1024 to 1439 px they are overlay panels that slide over the canvas; from 640 to 1023 px they are sheets. In all three forms they are non-modal: the canvas stays reachable and all shortcuts keep working. `L` and `I` toggle them, `Esc` closes an overlay. Below 640 px the editor shows the **Arrange view** (see [Device layouts](#device-layouts-desktop-tablet-mobile)). When the toolbar gets narrow it collapses step by step (labels become icons, Grid and Range move into `⋯`); Save always stays visible.

**Toolbar.** Back to all dashboards · name (click to rename, up to 60 characters; the arrow opens the switcher) · Default mark · **Build | Design** · Undo, Redo, History · device switcher · zoom (Fit, 50, 75, 100, 125 %; on Desktop also the preview widths 1280, 1440, 1920 and 2560 px; `Ctrl` + mouse wheel zooms around the pointer, `Z` toggles Fit ↔ 100 %) · grid overlay (`G`) · Range (the dashboard's default time range, shown when a widget follows it) · save state · Discard · Preview · Present · Save · `⋯` (Duplicate dashboard, Export JSON, Reset to template, Clear all widgets, Keyboard shortcuts, Delete dashboard).

### Widget library

The **Widgets** tab lists all 51 widgets by category: System, GPU, Storage, Network, Geo & Security, Docker, Logs & Events, General.

- Search with `/`: matches name, category, keywords ("temp", "speed", "ram") and data source.
- Category chips with counts ("available of total").
- **Available on this server only** (on by default). Widgets without a data source are collected in a hatched row "Not available on this server · n" at the end of each category; expand it to see them. Switch the filter off to see them in place, still hatched.
- Each tile shows a glyph, the name and the default size, or a limitation ("integrated GPU only", "= CPU package", "counters only"). An "on canvas" tag marks widgets already placed; any widget can be placed several times.
- Hovering or focusing a tile for 400 ms opens a **live preview**: the real widget with live data in the dashboard's theme, a description, sizes, the data source and its state, and the variants. For unavailable widgets it shows the reason and a suggested alternative.

To add a widget, **drag** the tile onto the canvas, or **click** it (or press `Enter`): it lands at the first free place of the selected section (otherwise the last section), the canvas scrolls there and the widget flashes once. On touch screens tiles are added by tapping.

The **Outline** tab is a tree of sections, groups and widgets. It is the precise way to select (click, `Ctrl`/`Shift` + click), the only way to reach widgets hidden on the current device, and the keyboard alternative to dragging: reorder rows by dragging or with `Alt+↑` / `Alt+↓`, also across sections. Each row has a visibility toggle for the current device, a lock and a `⋯` menu (including "Move to group").

### Canvas, selection, move and resize

| Action | Pointer | Keyboard |
|---|---|---|
| Select | click; `Ctrl`/`Shift` + click adds or removes; drag on empty canvas draws a marquee | `Tab` / `Shift+Tab` walk the widgets in reading order and leave the canvas at the ends; `Ctrl+A` selects all in the section (again: all) |
| Move | drag the widget or the grip of its action bar | arrow keys by one cell; precise mode: `Space` grabs, arrows move, `Space` drops, `Esc` cancels |
| Resize | drag one of the eight handles | `Shift` + arrow keys by one cell |
| Duplicate | action bar | `Ctrl+D` (to the right if there is room, otherwise below) |
| Copy, cut, paste | – | `Ctrl+C`, `Ctrl+X`, `Ctrl+V`; also between dashboards in the same tab |
| Copy / paste style | action bar `⋯` | `Ctrl+Alt+C` / `Ctrl+Alt+V` (appearance and visualization settings) |
| Remove | action bar | `Del` / `Backspace`; no confirmation, a toast offers Undo |
| Group / ungroup | multi-selection bar | `Ctrl+G` / `Ctrl+Shift+G` |
| Properties | the panel follows the selection | `Enter` moves focus into the panel; `Esc` returns |
| Context menu | right click | `Shift+F10` |
| Deselect | click on empty canvas | `Esc` |

A selected widget shows an accent outline, handles, a size tag ("7 × 5") and an **action bar**: Move, Duplicate, Visible on (device toggles), `⋯` (Copy style, Paste style, Move to section…, Move to group…, Group / Ungroup or Remove from group, Lock position, Bring into view on other devices) and Remove. Several selected widgets share one bar with Duplicate, Group, Align top, Align left, Same height, Same width and Remove.

While dragging or resizing, the column and row grid appears (pin it with `G`), the ruler highlights the covered columns, a drop block shows the target cell, and other widgets give way. A widget cannot be made smaller than its minimum size; the size tag says "min 3 × 2" when you hit it. A locked widget cannot be moved.

**Packing.** With **Auto-arrange** on (the default) widgets float upwards. With it off, placement is free: empty cells stay empty and widgets cannot overlap ("No room here").

**Grid.** Each device has its own column count: Desktop 8, 12, 16 or 24 (default 12), Tablet 6 or 8, Mobile 2 or 4. Rows are 56 px high (48 px in compact density). Widget sizes in the catalogue are given for 12 columns; with another column count both width and minimum width scale, so a widget keeps its physical size.

**Empty states.** A blank dashboard shows "Drag a widget here" with quick buttons and a link to the templates. An empty section shows a dashed drop zone in the editor and is not shown in view mode or presentation.

### Sections and groups

A **section** is a full-width band with its own grid, used for structure ("Network", "Hardware and workloads"). Its header has the styles *Line*, *Plain* or *Hidden*. In the editor each section has a grip (drag or arrow keys to reorder sections), a widget count and a `⋯` menu: Rename (or double click the title), Add section above / below, Duplicate section, Collapse by default, Delete section. Deleting a section with widgets asks inline: *Delete*, *Keep widgets* (they move to the neighbouring section) or *Cancel*. "Add section" sits below the last section. A dashboard holds up to 12 sections. Collapsing a section in view mode is remembered in this browser.

Widgets **cannot be dragged from one section to another**. Use action bar `⋯` › **Move to section…**, cut and paste, or drag the row in the Outline.

A **group** is a set of widgets in one section that belong together and move as one. Select at least two widgets and press `Ctrl+G`. A group shows an owner bracket (a thin accent line with an optional label) across its top. Click selects the whole group; **double click** or `Enter` enters it so you can move and resize single members (the rest of the canvas dims; `Esc` leaves). Widgets join an existing group with **Move to group…** and leave it with **Remove from group**; dragging a member across the group border is not offered. Groups do not nest.

### Properties panel

The right panel always describes the current selection and never opens a dialog. Every change applies immediately and can be undone. A small dot before a label marks a setting that differs from the default; click it to reset that one setting.

| Selection | Panel |
|---|---|
| Nothing (Build mode) | **Dashboard**: name, default switch, auto-arrange, columns for the current device, spacing, default time range, counts (widgets of 60, sections, groups, hidden on this device, unavailable sources), "Open Design mode" and "Background image" (opens Design mode on the Background tab) |
| Nothing (Design mode) | The design tabs, see [Themes and Design mode](#themes-and-design-mode) |
| One widget | Header with type, location and "Reset widget to defaults" · frame strip with X, Y, W, H for the current device and device visibility · tabs **General**, **Appearance**, **Data**, **Visualization** (tabs without content are left out) · source footer with the data source and its state |
| Several widgets | Shared frame values, an **Arrange** section (align, same width / height, distribute) and only the settings all widgets have; differing values read "Mixed" |
| Section | Title, header style, collapsible, start collapsed, background (none, panel, custom colour), visibility per device, move up / down, add section below, delete |
| Group | Label, bracket on/off, bracket colour, members (click to enter), Ungroup, and the group's shared appearance |

The panel remembers the open tab and collapsed sections per widget type.

### Device layouts: Desktop, Tablet, Mobile

A dashboard has three layouts. Switch between them in the toolbar (`Shift+D`, `Shift+T`, `Shift+M`). The sheet is 1280 px wide on Desktop, 820 px on Tablet and 390 px on Mobile.

- **Desktop** is the source and always exists.
- **Tablet** and **Mobile** start as **Auto** (tag `AUTO` on the device button): they are derived from Desktop every time Desktop changes. Tablet scales widths to its column count and re-flows widgets in reading order. Mobile is a single-column stack in reading order; Spacer and vertical Divider are dropped.
- The first manual change on Tablet or Mobile (move, resize, reorder, hide) makes that layout **Custom** (accent dot on the device button). A notice above the canvas says so and offers **Reset to auto**.
- After that, Desktop edits no longer rearrange the custom layout. A widget added on Desktop is appended to the same section on the custom device and marked "New on Mobile" until you have seen it. Removing a widget removes it everywhere. Settings and appearance always apply to every device; position, size and visibility are per device.
- **Visibility per device**: the device toggles in the frame strip, the action bar and the Outline. Hidden widgets are not drawn on the canvas; the footer counts them and "Show hidden as outlines" draws them as dashed frames.
- **Layout checks**: a warning mark on a device button lists problems with "Show" and, where possible, "Fix": a widget hidden on every device, a widget below its minimum size (after an import), a chart narrower than 4 columns on Tablet, a long scroll before the first important widget on Mobile, content below the fold guide.

Which layout a viewer sees depends on the width of the dashboard area, not on the window: 1024 px and wider is Desktop, 640–1023 px Tablet, narrower Mobile (with 16 px of hysteresis so a scrollbar cannot make it flip). A 1024 px laptop leaves about 920 px next to the collapsed sidebar and therefore shows the Tablet layout, unless the dashboard hides the sidebar (Design › Layout).

**Phones.** Below 640 px the editor shows the **Arrange view** instead of the free canvas: the Mobile layout as a list with move up / down, height presets S · M · L, a visibility switch and properties per widget. "Add widget" opens the library. Desktop and Tablet cannot be changed from a phone.

**Touch screens** (any size). Tap a library tile to add a widget. Tap selects; a long press opens the menu. Widgets are moved only by the grip of the action bar and resized by the handles, so one-finger scrolling of the canvas always works.

## Customising widgets

Every widget has the **General** and **Appearance** tabs. Data widgets add **Data** and, where there is something to choose, **Visualization**.

**General**

| Setting | Notes |
|---|---|
| Title | Unset (default) shows the widget's type name in the current language. Text you type is never translated. An empty title shows no title |
| Description | Up to 140 characters; shown in the header, or as a tooltip when the header is hidden |
| Header | Shown · Compact · Hidden. With Hidden the live dot moves into the content corner |
| Link target | What the header arrow opens in view mode: the default area of the app, nothing, or another dashboard. The arrow is never shown in the editor, Preview or presentation |
| Lock position | The widget cannot be moved or resized until unlocked |

Position, size and device visibility are in the frame strip above the tabs.

**Appearance** (each value defaults to *Theme*, so it follows the dashboard design): background (theme panel, transparent or a colour), surface opacity 20–100 % (without an own value it follows the dashboard's **Widget opacity**, see [Widget surface](#widget-surface)), border colour and width (0, 1, 2 px), radius 0–24 px, shadow (theme, none, soft, raised), padding (theme, compact, comfortable or custom per side 0–32 px), text colour, font, value size (S–XL), title style (micro label or sentence case), icon (about 120 curated icons) and accent colour. Hatching, status colours, the live mark and the focus ring cannot be changed. Widgets that draw no panel in their current variant (for example Text "Plain") show a note instead of the surface settings.

**Data** (depends on the widget): the source instance (interface, disk, container, sensor, service, GPU; "Auto" where the widget can choose, such as the main interface or the top N), time range, update interval (Live, 5 s, 10 s, 30 s, 1 min; it throttles redraws and never polls faster than the source delivers), format, unit (bit/s or B/s, °C or °F, GB or GiB) and decimals. A stored instance that no longer exists is listed as "<name> · missing".

**Visualization** (depends on the widget): variant (for example compact stat, gauge, line chart, bars, table, list, map), line thickness, fill, smooth lines, grid lines, animation, legend (off, header, below), a colour per series (theme colours follow the theme; custom colours are fixed), Y scale (auto or fixed) and warning / critical thresholds. Thresholds can follow the app's alert rule or use own values.

**Colours.** The colour picker offers the theme roles and series colours (they follow theme changes) and a custom colour (hex or `rgb()`, with opacity) plus the recent colours of the dashboard. A contrast pill warns below 4.5 : 1 for text and 3 : 1 for chart marks; it never blocks. Status colours (ok, warning, critical, info) are not offered.

**Time ranges.** A widget whose time range is **Dashboard** uses `?range=` from the URL (view and presentation), the range chosen in the Preview pill (Preview only), or the dashboard's default range. When a widget's source cannot deliver that range, it shows the nearest supported range and a range pill in its header ("24 h", tooltip "This widget cannot show 6 h. It shows 24 h.").

| Widgets | Supported ranges |
|---|---|
| History charts (CPU, cores, RAM, load, temperatures, GPU, disks, I/O, download / upload, traffic history, container charts) | 1 h · 6 h · 24 h · 7 d · 30 d |
| Traffic History totals, Network Traffic Distribution by volume | 6 h · 24 h · 7 d · 30 d |
| Global Traffic Map, Incoming Connections, Top Countries, Top IP Addresses (proxy accesses) | Live · 1 h · 24 h · 7 d · 30 d |
| Security Events, Failed Login Attempts | 24 h · 7 d |
| Top IP Addresses (conspicuous addresses) | always 7 d |
| Status Indicator (service check) | 24 h · 7 d · 30 d |
| Critical Errors, Warning Overview, System Event Timeline | 1 h · 6 h · 24 h · 7 d · 30 d |

History charts with ranges above 1 h refresh on a schedule (6 h and 24 h every minute, 7 d every 15 minutes, 30 d every hour), so a wall display never shows a frozen chart. Identical requests of several widgets are shared.

**Unknown widgets.** A widget type this version does not know (for example from an import made with a newer version) is kept as a placeholder with its data intact. The properties panel offers **Replace …** (pick another widget, keeping place and title) and **Remove**.

**Unavailable widgets.** A widget without a data source keeps its frame and title and shows a hatched block: "Data source not provided", a reason built from the server's data, and "Instead: …" where a related widget exists. The source footer offers **Replace with ‘…’** where an alternative exists, and in view mode a link to the relevant settings page where one helps (for example to load the Geo-IP database). An unavailable widget is never an error: no red, no retry. When the source appears later, the widget starts showing data without any action.

## Themes and Design mode

Switch the toolbar to **Design**. The selection is cleared, editor chrome on the canvas is hidden, the left panel shows the theme presets and the right panel the four design tabs **Theme**, **Style**, **Layout** and **Background**. Every change is live and undoable.

### Presets

| Preset | Character |
|---|---|
| **Midnight Dark** | The app's own dark look. Default for new dashboards |
| **Cyber Blue** | Deep navy with a slow vertical gradient, electric blue and cyan, tighter corners |
| **Aurora** | Teal-to-indigo gradient, large radii, sentence-case titles, more spacing |
| **Minimal Dark** | Panels in the background colour, defined by hairlines only; monochrome charts |
| **High Contrast** | Black, white text, 2 px borders, 112 % type, raised status colours |
| **Clean Light** | The light token set: white panels on light grey, for bright rooms |
| **NOC Command Center** | Near-black for large displays, ice-cyan and lavender, 125 % type, a narrower outer margin, no shadows |

Applying a preset replaces all Theme and Style values at once; layout values, the background image, widgets and per-widget overrides stay. It is one undo step. If widgets have their own colours, the toast offers to reset them. When you change a value afterwards the preset name shows "· edited" with **Reset style to preset**. **Save current style as my preset** stores the current Theme and Style values as your own preset (up to 20, per user, removable).

### Theme tab: colour roles

A theme is seven **colour roles**; everything else is derived from them.

| Role | Used for |
|---|---|
| Background | The dashboard ground (and the derived darker and lighter grounds, map land) |
| Panel | Widget surfaces and their raised variants |
| Border | Hairlines, grid lines |
| Text | Primary text; secondary text shades are derived and kept readable on the panel colour |
| Primary | Accent, live mark, main data series, bars in the normal range, heat scale |
| Secondary | Second series (upload, write) |
| Accent | Dashboard highlight: section markers, group brackets, header markers, icons of General widgets |

Below the roles a **contrast check** rates Text on Panel, Text on Background and Primary on Panel; it warns and never blocks. "Raster dots" switches the dot pattern of the background on or off.

Status colours (ok, warning, critical, info) and the hatching that marks unavailable data are **never** themable. Each preset chooses the dark or light base set, and status and hatch colours come from that base.

### Style tab

| Setting | Values |
|---|---|
| Corner radius | 0–24 px (inner radii follow) |
| Shadow intensity | None · Subtle · Soft · Raised |
| Border width | 0 · 1 · 2 px |
| Widget spacing | 0–32 px, step 4 |
| Outer spacing | 0–48 px, step 4 |
| Widget padding | Compact · Comfortable · Spacious |
| Font | Geist · Geist Mono · System UI · System serif (self-hosted and system fonts only) |
| Numbers | Sans tabular · Mono |
| Size scale | 87.5 · 100 · 112 · 125 · 150 %. **Applies in presentation mode**; the editor and view mode render at 100 % |
| Title style | Micro label · Sentence case |
| Value size | S · M · L |
| Header density | Normal (40 px) · Compact (32 px) |
| Widget opacity | 20–100 %, step 5 (default 100 %): the opacity of every widget surface |
| Frosted glass | Off · 2–24 px, step 2 (default Off): blurs what lies behind see-through widgets |

#### Widget surface

**Widget opacity** and **Frosted glass** (section "Widget surface" of the Style tab) make all widget panels, for example "RAM Usage" or "Storage Overview", see-through at once, so a background image or gradient shows through.

- Only the surface colour becomes see-through: the theme Panel colour, or a widget's custom background colour. Text, charts and icons are never dimmed.
- A widget's own **Appearance › Opacity** wins over the dashboard value, also when it is 100 %. Without an own value, Appearance shows "Follows the dashboard: 70 %" and the slider has a tick at the dashboard value; moving the slider back to exactly that value removes the own value, so the widget follows the dashboard again. An opacity set on a group counts as its members' own value; a member's own value still wins. For a group member without an own value, Appearance shows "Follows the group: 40 %" (or the dashboard value when the group sets none), and moving the slider back to exactly that value removes the member's own value; any other value, the dashboard's included, is kept as the member's own.
- Widgets whose background is **Transparent** stay fully transparent and never get glass.
- **Frosted glass** blurs (and slightly saturates) what lies behind every widget whose opacity is below 100 %, whether that comes from the dashboard or from the widget itself. On an opaque widget it has no effect; the tab notes "Glass shows only on widgets below 100 % opacity." The blur costs GPU time, which can matter on slow wall displays.
- **Sections** with a background (Panel or a colour) follow the dashboard's Widget opacity as well, but get no glass, so the widgets on them can still blur the image behind. Widgets on such a section show the section's tint behind them. Group frames paint no surface and do not change.
- With an image background and a Widget opacity below 60 %, a note warns that legibility may suffer (a plain hint once glass is on).
- When **Reduce transparency** is switched on in the app's Settings (Appearance), widget and section surfaces are drawn at full opacity and without blur. Transparent widgets stay transparent. The operating system's transparency setting (for example Windows "Transparency effects") does not affect dashboards, because their opacity is chosen explicitly.
- Both values are Style values: applying a preset replaces them (the built-in presets use 100 % and Off), **Reset style to preset** restores them, and **Save current style as my preset** includes them.

### Layout tab

| Setting | Values |
|---|---|
| Grid columns | per device: Desktop 8 · 12 · 16 · 24, Tablet 6 · 8, Mobile 2 · 4. Changing it re-flows that device's layout (widths and minimums scale, nothing is removed) |
| Auto-arrange | On (widgets float up) · Off (free placement) |
| Width | Full · Constrained (maximum width 1280, 1440, 1600 or 1920 px; aligned left or centre) |
| Section spacing | 0–64 px, step 4 |
| App sidebar when viewing | Default · Collapsed · Hidden. Applies only while this dashboard is viewed and never changes your stored sidebar preference. With Hidden, a 4 px strip at the left edge shows the sidebar on hover; `Ctrl+B` toggles it for the current visit |
| Default time range | 1 h · 6 h · 24 h · 7 d · 30 d (also in the editor toolbar) |
| Fold guide | Off · 16 : 9 · 16 : 10 · 21 : 9: a dashed line on the canvas that shows what fits on one presentation screen |
| Presentation | Scale, clock overlay and clock corner, see [Presentation mode](#presentation-mode) |

### Background tab

| Type | Options |
|---|---|
| Solid | The Background role colour |
| Gradient | Two colours, an angle (dial, stepper or the ↓ ↘ → presets) and "Fixed while scrolling" |
| Image | Drop a file or "Choose image" ("Replace image" once one is set); fit (Cover, Contain, Tile); placement (focal point, zoom, 3 × 3 presets, "Position on canvas", "Reset position"); dim 0–90 % (a scrim in the background colour, default 55 %); blur 0–24 px; "Fixed while scrolling"; Remove image |

The **Background image** button in the Dashboard panel (nothing selected, Build mode) switches to Design mode with the Background tab open.

**Tip:** to let the image show through the widgets, lower **Widget opacity** in the Style tab and add some **Frosted glass** (see [Widget surface](#widget-surface)).

#### Choosing an image

Drop a file on the drop zone or click **Choose image**. Background images are processed in the browser before they are stored:

- Accepted input: PNG, JPEG and WebP files up to 40 MiB. The type is checked by the file signature, not the name. SVG is not accepted, and there is no field for an external image address.
- The image is scaled down to at most **3840 px** on the long edge; smaller images keep their size and are never enlarged. The blur is baked in.
- Opaque images are re-encoded as **WebP** when the browser can produce it, otherwise as JPEG, with the quality stepped down from 0.86 until the image fits. Images with transparency are encoded as PNG; if the PNG is too large, WebP with transparency is tried. Only when the lowest quality still does not fit is the long edge reduced (3200, 2560, 1920, 1600, then 1280 px).
- **Limit: 1 MiB** after processing (measured as the length of the data URL, roughly 768 KiB of image data). The panel shows "812 KiB of 1 MiB", or a message when the image is still too large.
- The image is uploaded once and stored on the server under the SHA-256 hash of its bytes; the dashboard stores only that reference. It is served from the Command Center itself.
- **Replace image** keeps the fit, placement, dim and "Fixed while scrolling" of the previous image.

#### Placement

The **Placement** section shows a preview of the image in the shape the image really has on the dashboard (the whole sheet, or one screen when **Fixed while scrolling** is on; tiles at the same density), drawn the same way as the dashboard, with the dim applied and a sample "Aa" in the Text colour.

| Control | What it does |
|---|---|
| Fit | **Cover** fills the whole dashboard and crops the image · **Contain** shows the whole image, the background colour fills the rest · **Tile** repeats the image at its own pixel size |
| Focal point | The point of the image that stays in view, as X and Y in % of the image (0 = left / top, 100 = right / bottom). Drag the image in the preview (the crosshair marks the focal point), use the arrow keys on the focused preview (1 %, with `Shift` 10 %), or type the values in the X and Y fields |
| Zoom | 100–400 % for Cover; 25–400 % for Contain and Tile. Cover never goes below 100 %, so no gaps appear. Zooming keeps the focal point in place. For Tile it scales the tile size |
| Presets | The 3 × 3 grid sets the focal point to a corner, an edge centre or the centre. A preset is highlighted only while the focal point sits exactly on it |
| Position on canvas | Positions the image directly on the canvas, see below. While it is on, the button reads **Done positioning** |
| Reset position | Back to the centre at 100 % zoom |

Every drag, preset, zoom change and reset is one undo step ("Move background image", "Zoom background image", "Change background position", "Reset background position").

**Positioning on the canvas.** **Position on canvas** puts an overlay over the dashboard sheet, so the image can be placed at its real size and crop:

- Drag anywhere on the sheet to move the image; it follows the pointer.
- `Ctrl` + mouse wheel zooms the image by 10 % per notch (a touchpad pinch works the same way). The plain wheel still scrolls the canvas.
- Arrow keys move the focal point by 1 %, with `Shift` by 10 %.
- A bar on the overlay shows the focal point and zoom ("X 34 % · Y 60 % · 150 %"). Finish with **Done**, `Enter` or `Esc`. `Esc` closes the overlay first and never leaves Design mode.

While the overlay is on, widgets cannot be selected or moved. It is available only in Design mode with an image background, and it switches off by itself in Preview, in a version preview, when you leave Design mode or when the image is removed.

#### Dim, blur and fixed

- **Dim** lays a scrim in the Background colour over the image so text stays legible. A legibility warning appears when text on the dimmed image would fall below 4.5 : 1.
- **Blur** is baked into the stored image, so no filter runs on a wall display. It can be changed only while the original is still in memory (in the editing session in which the image was chosen); afterwards the panel reads "Blur 12 px · choose the image again to change".
- **Fixed while scrolling** keeps the image in place while the dashboard scrolls.

## Saving, drafts and versions

**Draft and saved version.** Every edit changes a **draft**, which is stored automatically. View mode, the default dashboard and wall displays show the **saved version** until you press **Save** (`Ctrl+S`). Nobody sees a half-arranged wall, and nothing is lost when a tab closes.

**Save state** (fixed place in the toolbar):

| State | Meaning |
|---|---|
| Saved | The draft equals the saved version (also after undoing back to it) |
| Unsaved changes | The draft differs and is stored on the server ("draft kept 16:19:40") |
| Saving… / storing draft… | A save or a draft store is running |
| Offline – kept locally | The server cannot be reached; the draft is kept in this browser and retried. Click to retry now |
| Could not save | The server answered with an error; click for details and "Try again" |
| Changed elsewhere | See [Conflicts](#conflicts) |

**Autosave and the local mirror.** The draft is stored on the server 1.5 s after the last change, at the latest 10 s after the first unsaved change, and when the tab is hidden or closed (best effort). In addition the editor mirrors the draft to this browser's local storage whenever input rests, per user and dashboard. The mirror survives a reload, a language switch, an expired session and a crashed tab, and is stored on the server at the next visit. Stale mirrors are cleaned up when the editor opens.

**Undo and redo.** At least 100 steps per dashboard and editing session (`Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`). One action is one step: a drag, a resize, a paste, a preset, a column change, a reset. Continuous input (slider, colour drag, typing) becomes one step after 500 ms of rest. Every step has a name ("Move ‘Traffic History’"). The history survives Save, mode switches, Preview, a language switch and an expired session; it is cleared when you leave the editor.

**History popover** (clock icon in the toolbar):

- *This session*: the undo steps, newest first; click one to jump there.
- *Saved versions*: the last 10 saved versions with time, widget count and a blueprint, and a cause where one applies ("Before reset to template"). Click a version to preview it read-only on the canvas; **Restore** loads it as the draft (one undo step; nothing is overwritten until you save).

**Discard** returns to the saved version after a confirmation ("14 changes since 16:02"). A toast offers Undo for 10 seconds.

**Leaving the editor.** If you navigate away with unsaved changes, a dialog offers **Save and leave**, **Leave, keep draft** and **Cancel**. The draft is kept either way and can be continued later; opening the dashboard again shows "Continuing the draft from 16:19" with "Discard draft". The browser's own "leave page" prompt appears only while the draft is not yet stored on the server. Present from the editor and the return from it do not prompt.

### Conflicts

Every dashboard has a saved revision and a draft revision. The editor compares them, not clock times. Changes from another tab of the same browser are noticed at once; changes from another device within 30 seconds.

| Situation | What you see |
|---|---|
| The dashboard was saved in another tab or on another device while you edit | Save state "Changed elsewhere" and a bar: **Keep my draft** (your next save replaces the other version), **Load the saved version** (your draft is discarded; undoable) or **Save mine as a copy** (a new dashboard with your draft) |
| The draft kept in this browser differs from the draft stored on the server (for example after working offline while another browser stored a draft) | A bar "A draft from this browser (16:31) differs from the stored one" with **Use this draft** and **Use stored draft** |

While a conflict bar is shown, Save and autosave are paused until you choose. Nothing is overwritten silently.

## Presentation mode

Presentation mode shows a dashboard alone on the screen, for wall monitors, second screens and control rooms.

**Start**: **Present** in view mode, in the editor (shows the **draft**, marked "Draft" in the control pill; exiting returns to the editor) or on a card; key `F`; the command palette ("Present <default dashboard>"); or the URL `/dashboards?d=<id>&present=1`.

**What changes**: the status bar, sidebar, bottom bar, page header, page padding and banners disappear; the dashboard fills the window on its own background. Toasts are not shown. Widgets stay interactive (tooltips) but nothing navigates away. The pointer hides after 3 s of rest. For the first 4 s a hint says "Press Esc to exit · move the pointer for controls".

**Fullscreen.** Browsers grant fullscreen only in response to a click or key press. Started by a button or `F`, presentation enters browser fullscreen. Started **from a URL** (bookmark, autostart, reload), it runs chrome-free **inside the window**, and the control pill offers **Enter fullscreen**. Fullscreen works over plain HTTP.

**Exit**: `Esc`, the Exit button, or leaving browser fullscreen. You return to where you started (editor, view mode or the management screen; from a URL: view mode). Leaving `F11` fullscreen does not end presentation mode.

**Control pill**: appears on pointer movement, touch or any key and hides after 3 s. Previous · Pause / Resume · Next · dashboard name · position dots · "Next: <name> in 18 s" · live state · clock toggle · Enter fullscreen (when not fullscreen) · Exit.

**Rotation.** Open the arrow next to Present in view mode › Rotation: choose and order the dashboards and the interval (15 s, 30 s, 1 min, 2 min, 5 min; default 30 s), then **Start rotation**. The rotation is stored per user; `&rotate=1` in the URL starts it. The next dashboard is loaded two seconds before the switch so its data is already there, then cross-faded (a hard cut with reduced motion). A 2 px progress line in the Primary colour runs along the bottom edge. Any manual switch restarts the interval. Dashboards that were deleted or fail to load are skipped.

**Presentation settings** (Design › Layout › Presentation):

| Setting | Values |
|---|---|
| Scale | **Fit screen** (default: everything above the fold guide fills the screen without scrolling; without a fold guide, the whole Desktop layout), Fit width (scroll with the arrow keys; the pill notes when part of the dashboard is below the screen edge), 100 %, 125 %, 150 %. The Style tab's size scale applies on top |
| Clock overlay | Off · Time · Time and date, in one of the four corners |

Presentation always uses the Desktop layout in Fit screen.

**Wall-display behaviour**

- Live data continues over the WebSocket; history charts refresh on their schedule; a newer saved version of a shown dashboard is picked up within 30 s. If the app was paused (`P`), presentation resumes live data and restores the pause state on exit. `P`, `T`, digits and other app keys do nothing during a presentation.
- Burn-in protection: every 10 minutes the content shifts by 2 px in a cycle of four positions; the outer 2 px stay free.
- A critical alert shows a 40 px banner at the top, and widgets that report a critical state (Container Status, Array Status, SMART Status, Status Indicator) glow red. During a rotation the dashboard is not forced to the one with the problem.
- A lost connection shows a small "Disconnected · retrying" pill; widgets mark their data as stale until the connection returns.

**Keeping the screen awake.** The Screen Wake Lock API is used where the browser offers it. Browsers offer it only on secure origins (HTTPS). Over plain HTTP the pill shows once, for 8 s: "The browser can keep the display awake only over HTTPS. Disable sleep on the display itself." Either serve the Command Center through an HTTPS reverse proxy on your LAN, or turn off display sleep in the operating system or the display.

**Unattended wall display.** Because a URL start cannot enter fullscreen by itself, use the browser's own kiosk or fullscreen start option, for example:

```bash
chromium --kiosk "http://192.168.1.10:8765/dashboards?d=<id>&present=1&rotate=1"
firefox --kiosk "http://192.168.1.10:8765/dashboards?d=<id>&present=1"
```

Sign in once in that browser profile with "Keep me signed in". If the session expires, the sign-in page appears and the presentation URL resumes after sign-in. The dashboard id is shown in the address bar when the dashboard is open.

## Import and export

### Export

**Export JSON** (card menu, view mode `⋯`, editor `⋯`) downloads `ucc-dashboard-<name>-<yyyy-mm-dd>.json` at once. The file contains the **saved version**:

- format marker `ucc-dashboard` and format version `1`, the app name and version, the export time;
- the dashboard name and the id of the exported dashboard (used to remap links to the dashboard itself on import);
- the document: sections, widgets and groups with their settings, all device layouts, the design, the default time range and the presentation settings;
- the background image, if any, embedded as a data URL so the file is self-contained, together with its fit, focal point and zoom.

It contains **no** measured values, history, credentials or user information. An unsaved draft is not included (the toast says so).

### Import

Click **Import** on the management screen, or drop a `.json` file anywhere on it. The file is read and checked in the browser, shown in an inline **Import review**, and checked again by the server when you import.

The review shows the file (name, size, format version), the dashboard (name, widgets, sections, theme, device layouts) and a list of issues, each with its location in the file (`sections[1].items[3].settings.iface`) and what will happen:

| Severity | Effect | Examples |
|---|---|---|
| **Error** | Blocks the import ("Cannot import") | Not a JSON file · not a dashboard export · created by a newer format version · file larger than 1.5 MiB · dashboard larger than 192 KiB after reading · more than 60 widgets |
| **Warning** | Import possible; something will differ on this server | Unknown widget type (kept as a placeholder) · an interface, container, disk, sensor, service, ping target or GPU does not exist here · a widget has no data source here · a widget cannot show the dashboard's range · a link target dashboard does not exist |
| **Adjusted** | A value was corrected automatically | A size below the minimum was raised · an invalid colour was replaced by the theme colour · an oversized or unsupported background image was removed · a background focal point or zoom out of range was corrected, or an incomplete focal point was removed (the 3 × 3 position applies) · text was shortened · a link with an unsupported address is shown as text · a group inside a group was dissolved |

**Import as new dashboard** creates a new dashboard; an import never replaces an existing one, and a name that already exists gets a number.

Older export files, whose background image has no focal point or zoom, import as before: the image is placed by its 3 × 3 position at 100 %, so such dashboards look exactly as they did.

**What is never executed or loaded.** An imported file is treated as data only:

- Unknown fields are dropped; every value is checked for type, range, length and allowed values. Colours must be hex or `rgb()` values.
- Every id in the file is replaced by a new one and all references (groups, layouts, link targets, rotation) are remapped. Ids from a file never reach the database.
- No HTML, script or style sheet in a file is ever rendered or run. Text is always shown as text. The Markdown widget uses a small built-in parser that produces plain elements; HTML and images in Markdown are shown as typed, and links are allowed only for `http:`, `https:` and `mailto:` (opened in a new tab without referrer).
- External image addresses are removed. An embedded background image must be JPEG, PNG or WebP (checked by its file signature, not its name). Its pixel dimensions are read from the file header and limited to 8192 px per side and 16 megapixels, then it is re-encoded through the same pipeline as an image chosen in the editor.
- Invisible direction-override and zero-width characters are removed from names and single-line texts.

## Keyboard shortcuts

Shortcuts do not act while you type in a field (except `Ctrl+S` in the editor) or while a dialog is open. `?` in the editor opens the editor's own shortcut list.

| Key | Where | Action |
|---|---|---|
| `D` | anywhere in the app | Open Custom Dashboard |
| `E` | view mode | Edit |
| `F` | view mode, editor, management screen | Present (the focused card or the default dashboard on the management screen). Elsewhere in the app `F` keeps its meaning "kiosk mode" |
| Arrows · `Enter` · `E` · `F` · `F2` · `Del` · `Shift+F10` | management screen, a card focused | Move focus · open · edit · present · rename · delete · card menu |
| `Ctrl+S` | editor | Save |
| `Ctrl+Z` · `Ctrl+Shift+Z` / `Ctrl+Y` | editor | Undo · redo |
| `V` | editor | Preview on / off |
| `G` · `L` · `I` | editor | Grid overlay · library · properties panel |
| `Z` | editor | Zoom Fit ↔ 100 % |
| `Shift+D` · `Shift+T` · `Shift+M` | editor | Device Desktop · Tablet · Mobile |
| `/` | editor | Search the library |
| `F6` · `Shift+F6` | editor | Next · previous region (toolbar, library, canvas, properties) |
| `Tab` · `Shift+Tab` | editor canvas | Next · previous widget; leaves the canvas at the ends |
| Arrows · `Shift` + arrows | editor, widget selected | Move · resize by one cell |
| `Space` | editor, widget selected | Grab · drop (precise keyboard move) |
| `Enter` | editor, selection | Properties panel · enter the group |
| `Del` · `Backspace` | editor | Remove |
| `Ctrl+D` · `Ctrl+C` · `Ctrl+X` · `Ctrl+V` | editor | Duplicate · copy · cut · paste |
| `Ctrl+Alt+C` · `Ctrl+Alt+V` | editor | Copy · paste style |
| `Ctrl+A` | editor | Select all (in the section, again: all) |
| `Ctrl+G` · `Ctrl+Shift+G` | editor | Group · ungroup |
| `Shift+F10` | editor | Menu of the selection |
| `Alt+↑` · `Alt+↓` | editor Outline | Move the row up · down |
| `Esc` | editor | Closes the innermost thing: popover → overlay panel → keyboard move → entered group → version preview → selection. It never leaves the editor; in Preview it returns to editing |
| `Ctrl+K` · `Ctrl+B` | editor | Command palette · sidebar (in the editor the sidebar stays collapsed) |
| `Esc` | presentation | Exit |
| `←` · `→` | presentation | Previous · next dashboard |
| `Space` | presentation | Pause · resume rotation |
| `1`–`9` | presentation | Jump to that dashboard of the rotation |
| `↑` · `↓` · `PageUp` · `PageDown` | presentation, Fit width | Scroll |

In the editor and in presentation, the app's single-key shortcuts (digits, `P`, `T`, `A`, `S`, `,`) are disabled, so a stray key cannot leave the editor, switch the theme or pause a wall display. `AltGr` combinations type their character as usual.

## Widget catalogue

Sizes are *default / minimum* in cells of the 12-column desktop grid (W × H, rows of 56 px). Every widget has the common General and Appearance settings; data widgets add Data and Visualization settings. "Not collected" means the Command Center has no collector for this value on any server yet; such widgets are listed under "Not available on this server" in the library and show the hatched unavailable state when placed.

### System (6)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| CPU Usage | 3×2 / 2×2 | Total CPU utilisation as stat with sparkline, gauge, line chart (total or per owner: host and each VM) or bar; optional temperature, power and load in the sub-line | Power shows "–" where the CPU reports no package power |
| CPU Core Usage | 5×4 / 4×3 | Every logical CPU as a heatmap grouped by owner (VM pinning), bars per thread, or a history heatmap (thread × time); cell value utilisation, clock or temperature | History heatmap only on screens 640 px and wider |
| RAM Usage | 3×2 / 2×2 | Memory in use as progress bar, gauge, budget bar (committed per consumer) or history; cache, buffers, ZFS ARC and swap optional | Limited: swap and buffers have no history (hatched legend entries) |
| System Load | 6×4 / 4×3 | Load average as line chart, three values (1 · 5 · 15 min) or stat; optionally per thread | Limited: history exists for the 1-minute load only |
| Uptime | 2×2 / 2×1 | Time since boot, boot date and time, or both | |
| System Temperature | 3×2 / 2×2 | Hottest value with its sensor, sensor list, gauge or line chart; up to 6 sensors (default CPU package, hottest disk, board maximum) | Fans are not part of this widget |

### GPU (5)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| GPU Usage | 3×2 / 2×2 | GPU utilisation as stat, gauge, line chart or engine bars (Render, Video, …) | Needs host GPU telemetry (Intel integrated GPU today). A GPU passed through to a VM shows "Passed through to VM <name>" |
| GPU Temperature | 2×2 / 2×2 | GPU temperature as stat, gauge or line chart | When the GPU has no sensor of its own, the CPU package temperature is shown with the pill "= CPU package" |
| VRAM Usage | 3×2 / 2×2 | Video memory in use | **Not collected.** Suggested instead: RAM Usage |
| GPU Power Consumption | 2×2 / 2×2 | Electrical power of the GPU | **Not collected.** "Replace with" creates an Information Card; choose the CPU power metric there |
| GPU Fan Speed | 2×2 / 2×2 | GPU fan speed in RPM or % | **Not collected.** System fans are not used as a substitute |

### Storage (6)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Storage Overview | 4×3 / 3×2 | Fill level of the array and every pool as bars, a capacity stat, or a split bar by share | Unraid usually reports no size per share, so the share split is mostly "not reported" |
| Disk Usage | 4×4 / 3×3 | Fill level per disk, pool or share as bar list, table or fullest disk | Parity disks read "no usage (parity)" |
| Disk Temperatures | 4×4 / 3×2 | Temperature per disk as list, line chart or hottest disk | Spun-down disks read "spun down"; disks without a sensor "no temperature sensor" |
| Disk I/O | 6×4 / 4×3 | Read and write rates as mirrored chart, bars per device or stat | Utilisation has no history |
| SMART Status | 4×3 / 3×2 | Health of all disks as summary, disk list with pills or matrix | Values from Unraid's last poll; disks are not woken |
| Array Status | 3×2 / 2×2 | Array state, optionally with parity check progress, mover and last check | |

### Network (8)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Download Speed | 3×2 / 2×2 | Current receive rate as stat with sparkline, gauge against link speed or line chart; optional peak in range | Gauge needs a reported link speed, otherwise it falls back to the stat |
| Upload Speed | 3×2 / 2×2 | Current send rate, as Download Speed | |
| Network Throughput | 3×2 / 3×2 | Download and upload together: two values, combined total or mirrored mini chart; optional utilisation, connections, errors | |
| Traffic History | 7×5 / 4×3 | Traffic of an interface over a period as mirrored areas, stacked or lines; totals row and peak line | Totals need 6 h or more ("from 6 h" at 1 h) |
| Active Connections | 3×2 / 2×2 | Number of open connections, split inbound / outbound / public, or a connection table (from 6×4) | Bytes per connection are not recordable (hatched column) |
| Network Interfaces | 6×4 / 4×3 | State and rates of the interfaces as table, cards or list; optional container interfaces | Container interfaces are polled every 10 s; virtual interfaces show "–" for utilisation |
| Network Errors | 3×2 / 2×2 | Errors and drops as counters or per interface, since boot or since the dashboard was opened | Limited: counters only, no rate history |
| Network Traffic Distribution | 5×4 / 4×3 | Who causes the traffic (containers, VMs or interfaces) as top list, stacked bar or donut; current rate or volume in a range | Host-network containers are counted under "Host"; volume needs 6 h or more |

### Geo & Security (6)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Global Traffic Map | 8×6 / 5×4 | Where connections come from and go to, compact or full; direction, map style, location labels and marker kinds selectable | Needs the Geo-IP database; HTTP accesses need the Nginx Proxy Manager log. Tunnel accesses are never placed on the map. The DB-IP attribution is always visible |
| Incoming Connections | 4×4 / 3×3 | Latest inbound accesses as live list, count or timeline bars | Tunnel accesses read "Origin hidden" |
| Top Countries | 4×4 / 3×3 | Countries by number of accesses as bar list, table or top 3 | Needs the Geo-IP database |
| Top IP Addresses | 4×4 / 3×3 | Most frequent sources from proxy accesses or conspicuous addresses, as list or table | Conspicuous addresses always cover the last 7 days |
| Security Events | 5×4 / 3×3 | What the Security Center noticed, as event list, situation checklist or timeline bars | "Firewall" is not monitored (hatched) |
| Failed Login Attempts | 4×3 / 2×2 | Failed sign-ins as count, bars per hour or latest attempts | Observation only; the Command Center blocks nothing. No filter by service |

### Docker (6)

Docker widgets are read-only; containers are started and stopped on the Docker page.

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Container Overview | 3×2 / 2×2 | How many containers run, with status matrix, CPU / RAM overview or count only | |
| Running Containers | 4×4 / 3×3 | Containers with key figures as compact list, cards or status only; sortable, filterable | |
| Container CPU Usage | 5×4 / 3×3 | CPU per container as top list, lines (top 5) or stacked area | Containers whose names do not fit the history key rules show "No history for this name" |
| Container RAM Usage | 5×4 / 3×3 | Memory per container, absolute or relative to its limit | Containers without a limit show "no limit" |
| Container Network Traffic | 5×4 / 3×3 | Traffic per container as top list with split bar or mirrored lines | Host-network containers show "Network not separable" |
| Container Status | 4×3 / 2×2 | Health of chosen containers as matrix, problems only or a single tile | Reports a critical state for the presentation glow |

### Logs & Events (5)

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Live Log Stream | 8×5 / 4×3 | Log rows as they arrive, filtered by severity, category, source and text; repeats grouped | Firewall category has no source (hatched) |
| Recent Events | 4×5 / 3×3 | Important events in plain language (alerts, containers, security, logs) | Limited: container events are listed only since the dashboard was opened |
| Critical Errors | 4×4 / 3×2 | Errors that need attention as list, count or count with latest entry | |
| Warning Overview | 4×3 / 3×2 | Warnings by category as bars, count or list | |
| System Event Timeline | 8×3 / 4×2 | When things happened, stacked by severity, with markers | Markers show the last boot and the last parity check only |

### General (9)

These widgets need no data source, except Status Indicator and Information Card.

| Widget | Size | What it shows | Availability notes |
|---|---|---|---|
| Text | 3×1 / 1×1 | A line or short paragraph (500 characters), plain or on a panel | |
| Markdown | 4×3 / 2×1 | Formatted notes (4,000 characters): headings, bold, italic, code, lists, links, rules | HTML and images are shown as typed |
| Clock | 3×2 / 2×1 | The time, with seconds or with date; 24 h or 12 h; server or device time zone | |
| Date | 3×1 / 2×1 | The date, long, short or with weekday; optional calendar week | Uses the device time zone |
| Custom Header | 12×1 / 3×1 | A title band, optionally with subtitle or host name and system status | |
| Divider | 12×1 / 1×1 | A horizontal or vertical line, optionally with a label | Vertical dividers are dropped in Mobile Auto |
| Spacer | 2×1 / 1×1 | Deliberate empty space (a dashed frame in the editor only) | |
| Status Indicator | 3×1 / 1×1 | One state as dot, pill or tile: system status, array, a service check, a container, a ping target or a data source | A subject that no longer exists shows "Not found: <name>" |
| Information Card | 3×2 / 2×1 | One labelled value: static text or a metric (CPU, memory, CPU temperature, CPU power, disk temperature or fill, container memory, receive / send rate, latency, packet loss), optionally with sparkline | Latency and packet loss show the live ping value |

## Limits

| Limit | Value |
|---|---|
| Dashboards per user | 50 |
| Widgets per dashboard (group members count) | 60; a notice appears from 40 ("Many live widgets can slow down older devices") |
| Sections per dashboard | 12 |
| Dashboard document (draft or saved version, without image) | 192 KiB |
| Background image file to choose | 40 MiB (PNG, JPEG or WebP) |
| Background image after processing | 3840 px on the long edge; 1 MiB data-URL length (about 768 KiB of image data) |
| Background image dimensions (stored images) | 8192 px per side, 16 megapixels |
| Export / import file | 1.5 MiB |
| Saved versions kept per dashboard | 10 |
| Undo steps per editing session | 100 |
| Dashboard name | 80 characters (60 in the editor toolbar field) |
| Widget title / description | 120 / 140 characters |
| Text widget / Markdown widget | 500 / 4,000 characters |
| Own presets per user | 20 |
| Dashboards in the rotation | 50 |
| Image uploads per user | 60 new images or 16 MiB per 24 h; 256 MiB for all stored dashboard images |
| Recently deleted | restorable for 7 days, then purged |
| Unreferenced images | removed after 24 hours |

## Known limitations

- **No drag between sections.** Widgets move only inside their section by dragging. Use **Move to section…**, cut and paste, or the Outline to move them to another section.
- **Touch editing is basic.** Adding by tap, moving by the action-bar grip and resizing by the handles work, but have had little testing on real touch devices. On phones only the Mobile layout can be arranged (Arrange view), and it cannot move widgets between sections.
- **Size scale applies in presentation mode only.** The editor and view mode render the dashboard at 100 %; the Style tab says so. (CSS `zoom` broke chart tooltips and hit-testing, so the editor zoom uses a transform and the size scale is applied through the root font size in presentation.)
- **Three GPU widgets are not collected**: VRAM Usage, GPU Power Consumption and GPU Fan Speed show the unavailable state on every server until collectors exist. Host GPU telemetry covers Intel integrated GPUs today.
- **Dashboards are per user; there is no sharing between users.** Use export and import to copy a dashboard. Background images are stored once per image content and are not tied to an owner.
- **Local drafts stay in the browser after sign-out.** The local draft mirror is cleaned up when the editor opens (stored mirrors after one day, all after 30 days), not at sign-out. On a shared browser, clear the site data after use.
- **Charts have no "Show as table" view yet.** Their accessible name includes a summary (range, latest, minimum and maximum per series).
- **A new dashboard left without changes is kept.** Delete it from the management screen if you do not need it.
- **"Replace with" for GPU Power Consumption** creates a plain Information Card; choose the CPU power metric yourself.
- **Dashboard descriptions** are not supported; widgets have descriptions.
- **"Fixed while scrolling"** backgrounds can look slightly different in the editor, because the canvas scrolls instead of the page.
- **History for container names** that contain characters outside the history key rules is not available; live values still work.
- Feature tested so far on a single Unraid 7.3 server with an Intel CPU and integrated GPU.

See also: [Features](features.md#custom-dashboard) · [Architecture](architecture.md#custom-dashboard) · [FAQ](faq.md) · [Troubleshooting](troubleshooting.md#custom-dashboard).
