// Server-side mirror of the Custom Dashboard contract types.
// Source of truth: web/src/features/dashboards/model/types.ts and api-types.ts (the server cannot import
// web code). Keep the shapes in sync when the contract changes.

export type Range = '1h' | '6h' | '24h' | '7d' | '30d';
export type Device = 'desktop' | 'tablet' | 'mobile';
export type ColorValue = string;
export type ColorRole = 'background' | 'panel' | 'border' | 'text' | 'primary' | 'secondary' | 'accent';
export type FontId = 'theme' | 'geist' | 'geist-mono' | 'system-ui' | 'system-serif' | 'system-mono';
export type Title = string | null;

export interface LayoutEntry {
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
  isNew?: boolean;
}
export type DeviceLayout = Record<string, LayoutEntry>;

export interface Appearance {
  background?: 'transparent' | ColorValue;
  opacity?: number;
  borderColor?: ColorValue;
  borderWidth?: 0 | 1 | 2;
  radius?: number;
  shadow?: 'none' | 'soft' | 'raised';
  padding?: 'compact' | 'comfortable' | { t: number; r: number; b: number; l: number };
  textColor?: ColorValue;
  font?: FontId;
  valueSize?: 'S' | 'M' | 'L' | 'XL';
  titleStyle?: 'micro' | 'sentence';
  icon?: string;
  accent?: ColorValue;
}

export type LinkTarget = 'default' | 'none' | { dashboard: string };

export interface WidgetItem {
  kind: 'widget';
  id: string;
  type: string;
  title: Title;
  description?: string;
  header?: 'shown' | 'compact' | 'hidden';
  link?: LinkTarget;
  locked?: boolean;
  variant?: string;
  settings: Record<string, unknown>;
  appearance?: Appearance;
}

export interface GroupItem {
  kind: 'group';
  id: string;
  label?: string;
  bracket?: boolean;
  bracketColor?: ColorValue;
  appearance?: Appearance;
  members: WidgetItem[];
}

export type SectionItem = WidgetItem | GroupItem;

export interface Section {
  id: string;
  title: Title;
  headerStyle: 'rule' | 'plain' | 'hidden';
  collapsible?: boolean;
  collapsedByDefault?: boolean;
  background?: 'none' | 'panel' | ColorValue;
  hiddenOn?: Device[];
  items: SectionItem[];
}

export type Background =
  | { kind: 'solid' }
  | { kind: 'gradient'; from: ColorValue; to: ColorValue; angle: number; fixed?: boolean }
  | {
      kind: 'image';
      asset: string;
      width: number;
      height: number;
      fit: 'cover' | 'contain' | 'tile';
      position: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
      /** free focal point in % of the image (0..100, both or neither); overrides `position` when present */
      focusX?: number;
      focusY?: number;
      /** integer %, 25..400 (default 100) */
      zoom?: number;
      dim: number;
      blur: number;
      fixed?: boolean;
    };

/** Style part of a design; also the shape of a user's custom preset. */
export interface DesignCore {
  preset: string;
  base: 'dark' | 'light';
  roles: Record<ColorRole, ColorValue>;
  pins?: Record<string, ColorValue>;
  rasterDots: boolean;
  radius: number;
  shadow: 0 | 1 | 2 | 3;
  borderWidth: 0 | 1 | 2;
  /** default opacity of every widget surface in %, 20-100 step 5; absent = 100 */
  surfaceOpacity?: number;
  /** frosted-glass backdrop blur in px, 0-24 step 2; absent or 0 = off */
  glass?: number;
  gap: number;
  outer: number;
  padding: 'compact' | 'comfortable' | 'spacious';
  font: FontId;
  numbers: 'sans' | 'mono';
  sizeScale: number;
  titleStyle: 'micro' | 'sentence';
  valueSize: 'S' | 'M' | 'L';
  headerDensity: 'normal' | 'compact';
}

export interface Design extends DesignCore {
  background: Background;
  width: 'full' | 'constrained';
  maxWidth: 1280 | 1440 | 1600 | 1920;
  align: 'left' | 'center';
  sectionSpacing: number;
  sidebar: 'normal' | 'collapsed' | 'hidden';
  foldGuide: 'off' | '16:9' | '16:10' | '21:9';
}

export interface PresentationSettings {
  scale: 'fit-screen' | 'fit-width' | '100' | '125' | '150';
  clock: 'off' | 'time' | 'datetime';
  clockPos: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
}

export interface DashboardDoc {
  format: 'ucc-dashboard';
  v: 1;
  range: Range;
  autoArrange: boolean;
  cols: { desktop: 8 | 12 | 16 | 24; tablet: 6 | 8; mobile: 2 | 4 };
  design: Design;
  presentation: PresentationSettings;
  sections: Section[];
  layouts: { desktop: DeviceLayout; tablet: DeviceLayout | null; mobile: DeviceLayout | null };
}

export interface DashboardMeta {
  id: string;
  name: string;
  isDefault: boolean;
  savedRev: number;
  draftRev: number;
  hasDraft: boolean;
  created: number;
  savedAt: number;
  draftAt: number | null;
  template?: string | null;
}

export interface DashboardPrefs {
  rotation: { ids: string[]; intervalS: 15 | 30 | 60 | 120 | 300 };
  customPresets: { id: string; name: string; design: DesignCore }[];
}

export interface Issue {
  path: string;
  message: string;
}
