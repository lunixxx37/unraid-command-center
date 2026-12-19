// Custom Dashboard document model (format "ucc-dashboard", version 1).
// CONTRACT FILE: shared by server validation, editor, renderer, import/export. Change only together with
// DASHBOARD_FORMAT_VERSION and a migration in model/migrate.ts.
// Spec: docs/design/custom-dashboard.md §2.3, §5.5, §5.6, §8, §9, §10.

import type { Range } from '@/lib/series';

export const DASHBOARD_FORMAT = 'ucc-dashboard' as const;
export const DASHBOARD_FORMAT_VERSION = 1 as const;

export type Device = 'desktop' | 'tablet' | 'mobile';
export const DEVICES: Device[] = ['desktop', 'tablet', 'mobile'];

export type DesktopCols = 8 | 12 | 16 | 24;
export type TabletCols = 6 | 8;
export type MobileCols = 2 | 4;

/** Ids: prefix + 24 hex chars from crypto.getRandomValues (model/ids.ts newId). */
export type DashboardId = string; // d_…
export type SectionId = string; // s_…
export type WidgetId = string; // w_…
export type GroupId = string; // g_…
export type ItemId = WidgetId | GroupId;

/**
 * A colour as stored: '#rgb' | '#rrggbb' | 'rgb(r g b / a)' | 'rgb(r, g, b)' (fixed colour)
 * or 'role:<ColorRole>' / 'series:<3..10>' (reference that follows the theme).
 * Never 'var(...)', never named colours. Validated by model/color.ts.
 */
export type ColorValue = string;
export type ColorRole = 'background' | 'panel' | 'border' | 'text' | 'primary' | 'secondary' | 'accent';

export interface Rect { x: number; y: number; w: number; h: number }
export interface LayoutEntry extends Rect { hidden?: boolean; /** "New on <device>" marker (§9.3) */ isNew?: boolean }
/**
 * Layout of one device: entries keyed by item id. Section-level items (widgets, groups) are relative to
 * their section grid; group members are relative to their group's nested grid.
 */
export type DeviceLayout = Record<ItemId, LayoutEntry>;

/** Title: null = unset (renders translated type name), '' = no title, otherwise user text (never translated). */
export type Title = string | null;

export type HeaderMode = 'shown' | 'compact' | 'hidden';
export type LinkTarget = 'default' | 'none' | { dashboard: DashboardId };

/** Per-widget appearance overrides; every field optional = follow the dashboard theme (§5.6.4). */
export interface Appearance {
  background?: 'transparent' | ColorValue;
  /** surface opacity 20–100 */
  opacity?: number;
  borderColor?: ColorValue;
  borderWidth?: 0 | 1 | 2;
  /** px 0–24 */
  radius?: number;
  shadow?: 'none' | 'soft' | 'raised';
  padding?: 'compact' | 'comfortable' | { t: number; r: number; b: number; l: number };
  textColor?: ColorValue;
  font?: FontId;
  valueSize?: 'S' | 'M' | 'L' | 'XL';
  titleStyle?: 'micro' | 'sentence';
  /** lucide icon name from the curated list (model/icons.ts) */
  icon?: string;
  accent?: ColorValue;
}

export interface WidgetItem {
  kind: 'widget';
  id: WidgetId;
  /** registry type id, e.g. 'sys.cpu'. Unknown types are kept and rendered as a placeholder. */
  type: string;
  title: Title;
  /** ≤ 140 chars */
  description?: string;
  header?: HeaderMode;
  link?: LinkTarget;
  locked?: boolean;
  /** variant id of the widget type (Visualization › Variant); absent = first variant */
  variant?: string;
  /** widget-specific settings (Data + Visualization tabs); keys/values defined by the widget type's SettingDef list */
  settings: Record<string, unknown>;
  appearance?: Appearance;
}

export interface GroupItem {
  kind: 'group';
  id: GroupId;
  label?: string;
  /** owner bracket on top (default true) */
  bracket?: boolean;
  bracketColor?: ColorValue;
  appearance?: Appearance;
  /** ≥ 2 members, widgets only (groups do not nest) */
  members: WidgetItem[];
}

export type SectionItem = WidgetItem | GroupItem;

export interface Section {
  id: SectionId;
  title: Title;
  headerStyle: 'rule' | 'plain' | 'hidden';
  collapsible?: boolean;
  collapsedByDefault?: boolean;
  background?: 'none' | 'panel' | ColorValue;
  hiddenOn?: Device[];
  items: SectionItem[];
}

export type FontId = 'theme' | 'geist' | 'geist-mono' | 'system-ui' | 'system-serif' | 'system-mono';
export type PresetId = 'midnight' | 'cyber-blue' | 'aurora' | 'minimal-dark' | 'high-contrast' | 'clean-light' | 'noc' | `custom:${string}`;

export type Background =
  | { kind: 'solid' }
  | { kind: 'gradient'; from: ColorValue; to: ColorValue; angle: number; fixed?: boolean }
  | {
      kind: 'image';
      /** sha256 hex of the processed image, served by GET /api/dashboards/assets/<hash> */
      asset: string;
      width: number;
      height: number;
      fit: 'cover' | 'contain' | 'tile';
      /** anchor in a 3×3 grid, e.g. 'center', 'top-left' */
      position: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
      /**
       * Free focal point in % of the image (0 = left/top, 100 = right/bottom), set by dragging the image or by
       * the X/Y fields. When both are present they override `position` (which stays the nearest 3×3 anchor for
       * older readers). The focal point is also the origin of `zoom`. Optional; the schema stays v1.
       */
      focusX?: number;
      focusY?: number;
      /**
       * Integer %, stored range 25–400, default 100: scales the fitted image (cover / contain) around the focal
       * point, or the tile size (tile). Cover never goes below 100 when rendered (no gaps).
       */
      zoom?: number;
      /** 0–90 % scrim in the background colour */
      dim: number;
      /** px baked into the image (informational) */
      blur: number;
      fixed?: boolean;
    };

export interface Design {
  /** preset the design is based on (also after edits) */
  preset: PresetId;
  base: 'dark' | 'light';
  /** role colours, fixed colours only ('#rrggbb' or rgb()) */
  roles: Record<ColorRole, ColorValue>;
  /** pinned derived tokens, e.g. { '--cc-text-2': a fixed colour value } (§8.2) */
  pins?: Record<string, ColorValue>;
  rasterDots: boolean;
  background: Background;
  /** px 0–24 */
  radius: number;
  shadow: 0 | 1 | 2 | 3;
  borderWidth: 0 | 1 | 2;
  /**
   * Opacity of every widget surface in %, 20–100 step 5; absent = 100. A widget's own Appearance › Opacity
   * overrides it. Only the surface is affected, never the content. Optional; the schema stays v1.
   */
  surfaceOpacity?: number;
  /**
   * Frosted glass: backdrop blur in px behind see-through widget surfaces, 0–24 step 2; absent or 0 = off.
   * Takes effect only where the effective surface opacity is below 100 and the surface is not 'transparent'.
   */
  glass?: number;
  /** grid gap px 0–32 step 4 */
  gap: number;
  /** sheet padding px 0–48 step 4 */
  outer: number;
  padding: 'compact' | 'comfortable' | 'spacious';
  font: FontId;
  numbers: 'sans' | 'mono';
  /** 0.875 | 1 | 1.12 | 1.25 | 1.5 */
  sizeScale: number;
  titleStyle: 'micro' | 'sentence';
  valueSize: 'S' | 'M' | 'L';
  headerDensity: 'normal' | 'compact';
  width: 'full' | 'constrained';
  maxWidth: 1280 | 1440 | 1600 | 1920;
  align: 'left' | 'center';
  /** px 0–64 step 4 */
  sectionSpacing: number;
  sidebar: 'normal' | 'collapsed' | 'hidden';
  foldGuide: 'off' | '16:9' | '16:10' | '21:9';
}

export interface PresentationSettings {
  scale: 'fit-screen' | 'fit-width' | '100' | '125' | '150';
  clock: 'off' | 'time' | 'datetime';
  clockPos: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

/** The document = everything that is versioned (draft / saved / versions / export). Name and default flag are metadata. */
export interface DashboardDoc {
  format: typeof DASHBOARD_FORMAT;
  v: typeof DASHBOARD_FORMAT_VERSION;
  range: Range;
  autoArrange: boolean;
  cols: { desktop: DesktopCols; tablet: TabletCols; mobile: MobileCols };
  design: Design;
  presentation: PresentationSettings;
  sections: Section[];
  /** tablet/mobile null = Auto (derived from desktop, §9.2) */
  layouts: { desktop: DeviceLayout; tablet: DeviceLayout | null; mobile: DeviceLayout | null };
}

/** Metadata of a stored dashboard (server row). */
export interface DashboardMeta {
  id: DashboardId;
  name: string;
  isDefault: boolean;
  /** increases with each Save */
  savedRev: number;
  /** increases with each stored draft; 0 = no draft */
  draftRev: number;
  hasDraft: boolean;
  /** ms epoch */
  created: number;
  savedAt: number;
  draftAt: number | null;
  /** origin template id if created from one */
  template?: string | null;
}

/** Export file (§12.1). Image embedded as data URL. */
export interface DashboardExport {
  format: typeof DASHBOARD_FORMAT;
  v: typeof DASHBOARD_FORMAT_VERSION;
  exportedAt: string;
  app: { name: 'Unraid Command Center'; version: string };
  name: string;
  /** id of the exported dashboard, so an import can remap a link to the dashboard itself (§2.3) */
  sourceId?: DashboardId;
  doc: DashboardDoc;
  /** present when design.background.kind === 'image' */
  image?: { dataUrl: string };
}

/** Per-user dashboard preferences (rotation, own presets). */
export interface DashboardPrefs {
  rotation: { ids: DashboardId[]; intervalS: 15 | 30 | 60 | 120 | 300 };
  customPresets: { id: string; name: string; design: Omit<Design, 'background' | 'width' | 'maxWidth' | 'align' | 'sectionSpacing' | 'sidebar' | 'foldGuide'> }[];
}

/** Limits (§2.3). Server enforces the same values in server/src/dashboards/limits.ts. */
export const LIMITS = {
  dashboardsPerUser: 50,
  widgetsPerDashboard: 60,
  widgetsNotice: 40,
  sectionsPerDashboard: 12,
  docBytes: 192 * 1024,
  /** length of the processed background image data URL (≈ 768 KiB of image bytes) */
  imageDataUrlBytes: 1024 * 1024,
  /** export file: document plus the embedded image data URL */
  fileBytes: 1536 * 1024,
  versionsKept: 10,
  nameChars: 80,
  titleChars: 120,
  descriptionChars: 140,
  textChars: 500,
  markdownChars: 4000,
  undoSteps: 100,
} as const;

/** Runtime width breakpoints of the logical sheet width (§9.1), 16 px hysteresis applied by the renderer. */
export const DEVICE_BREAKPOINTS = { tablet: 640, desktop: 1024 } as const;
/** Sheet width of each device in the editor (§9.1). */
export const DEVICE_EDITOR_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 820, mobile: 390 };
