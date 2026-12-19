// Default values and constructors for dashboard documents (spec §2.3, §5.5, §8.5, §8.6, §10.2).

import type { Range } from '@/lib/series';
import { newId } from './ids';
import { DEFAULT_PRESET, applyPreset, getPreset, type BuiltinPresetId } from './presets';
import {
  DASHBOARD_FORMAT,
  DASHBOARD_FORMAT_VERSION,
  type DashboardDoc,
  type Design,
  type DesktopCols,
  type MobileCols,
  type PresentationSettings,
  type Section,
  type TabletCols,
  type WidgetItem,
} from './types';

export const RANGES: readonly Range[] = ['1h', '6h', '24h', '7d', '30d'];
export const DEFAULT_RANGE: Range = '24h';

export const DESKTOP_COLS: readonly DesktopCols[] = [8, 12, 16, 24];
export const TABLET_COLS: readonly TabletCols[] = [6, 8];
export const MOBILE_COLS: readonly MobileCols[] = [2, 4];
export const DEFAULT_COLS: { desktop: DesktopCols; tablet: TabletCols; mobile: MobileCols } = { desktop: 12, tablet: 8, mobile: 4 };

/** Allowed size scale stops (§8.5). */
export const SIZE_SCALES: readonly number[] = [0.875, 1, 1.12, 1.25, 1.5];
export const MAX_WIDTHS: readonly Design['maxWidth'][] = [1280, 1440, 1600, 1920];

/** Layout-tab values of a new dashboard (§8.6). */
export const DEFAULT_LAYOUT_VALUES: Pick<Design, 'width' | 'maxWidth' | 'align' | 'sectionSpacing' | 'sidebar' | 'foldGuide'> = {
  width: 'full',
  maxWidth: 1440,
  align: 'center',
  sectionSpacing: 20,
  sidebar: 'normal',
  foldGuide: 'off',
};

export function defaultPresentation(): PresentationSettings {
  return { scale: 'fit-screen', clock: 'off', clockPos: 'top-right' };
}

/** Complete design of a preset with default layout values. */
export function defaultDesign(preset: BuiltinPresetId = DEFAULT_PRESET): Design {
  const p = getPreset(preset) ?? getPreset(DEFAULT_PRESET);
  if (!p) throw new Error('defaultDesign: preset table is empty');
  const seed: Design = {
    preset: p.id,
    ...p.style,
    roles: { ...p.style.roles },
    pins: { ...(p.style.pins ?? {}) },
    background: { kind: 'solid' },
    ...DEFAULT_LAYOUT_VALUES,
  };
  return applyPreset(seed, p.id);
}

/** New section. The first section of a new dashboard has a hidden header (§5.5). */
export function newSection(opts: { title?: string | null; headerStyle?: Section['headerStyle'] } = {}): Section {
  return { id: newId('s'), title: opts.title ?? null, headerStyle: opts.headerStyle ?? 'rule', items: [] };
}

/** New widget item with unset title and default settings (the registry merges its defaults at render time). */
export function newWidget(type: string, opts: { settings?: Record<string, unknown>; variant?: string } = {}): WidgetItem {
  const w: WidgetItem = { kind: 'widget', id: newId('w'), type, title: null, settings: { ...(opts.settings ?? {}) } };
  if (opts.variant) w.variant = opts.variant;
  return w;
}

/** New empty dashboard document: one section with a hidden header, Auto tablet and mobile layouts. */
export function newDoc(opts: { preset?: BuiltinPresetId; range?: Range; cols?: DesktopCols } = {}): DashboardDoc {
  return {
    format: DASHBOARD_FORMAT,
    v: DASHBOARD_FORMAT_VERSION,
    range: opts.range ?? DEFAULT_RANGE,
    autoArrange: true,
    cols: { ...DEFAULT_COLS, desktop: opts.cols ?? DEFAULT_COLS.desktop },
    design: defaultDesign(opts.preset),
    presentation: defaultPresentation(),
    sections: [newSection({ headerStyle: 'hidden' })],
    layouts: { desktop: {}, tablet: null, mobile: null },
  };
}

/** Fallback sizes for a widget type the registry does not know (placeholder). 12-column units. */
export const UNKNOWN_TYPE_SIZE = { w: 3, h: 2, minW: 1, minH: 1, mobileH: 2 } as const;
