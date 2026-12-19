// Widget registry contract (CONTRACT FILE). Every widget type of the catalogue (§7) is one WidgetType.
// The properties panel, library, import validation and availability resolver are generic over this shape.

import type { ComponentType, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Range } from '@/lib/series';
import type { Device, WidgetItem } from '../model/types';

export type WidgetCategory = 'system' | 'gpu' | 'storage' | 'network' | 'geo-security' | 'docker' | 'logs' | 'general';
export const WIDGET_CATEGORIES: WidgetCategory[] = ['system', 'gpu', 'storage', 'network', 'geo-security', 'docker', 'logs', 'general'];

/** Time range a widget may request; 'live' only for geo widgets. */
export type WidgetRange = Range | 'live';

export interface Option<V = string> { value: V; label: string; /** optional lucide glyph for Select rows */ icon?: LucideIcon; disabled?: boolean; hint?: string }

/** Context available when computing dynamic options (instances that exist now). Values come from live payloads. */
export interface OptionsContext {
  /** latest payload of a WebSocket topic (from lib/live getLatest), or undefined */
  latest: <T = any>(topic: string) => T | undefined;
  /** current settings of the widget instance (for options that depend on other settings) */
  settings?: Record<string, unknown>;
}

/** One setting of a widget type. The properties panel renders it generically. Labels are English source strings (t() applied by the panel). */
export interface SettingDef {
  key: string;
  tab: 'data' | 'viz';
  /** PropSection heading (English), e.g. 'Chart', 'Source' */
  section: string;
  label: string;
  /** one sentence shown under the control, optional */
  help?: string;
  control:
    | { kind: 'segmented'; options: Option[] }
    | { kind: 'select'; options: Option[] | ((ctx: OptionsContext) => Option[]) }
    | { kind: 'multi'; options: Option[] | ((ctx: OptionsContext) => Option[]); max?: number; auto?: boolean }
    | { kind: 'toggle' }
    | { kind: 'slider'; min: number; max: number; step: number; unit?: string }
    | { kind: 'stepper'; min: number; max: number; step?: number; unit?: string }
    | { kind: 'text'; maxLength: number; multiline?: boolean }
    | { kind: 'markdown'; maxLength: number }
    | { kind: 'color' }
    | { kind: 'threshold'; unit?: string; min?: number; max?: number }
    | { kind: 'icon' }
    | { kind: 'range'; /** supported ranges; 'dashboard' is always offered in addition */ ranges: WidgetRange[] };
  default: unknown;
  /** show this setting only when the predicate holds (e.g. only for a variant) */
  when?: (settings: Record<string, unknown>, variant: string) => boolean;
}

/** Standard settings every chart variant gets (§7.1); widgets add `...CHART_SETTINGS` (defined in widgets/common/settings.ts). */
export type CommonChartKey = 'lineWidth' | 'fill' | 'smooth' | 'legend' | 'grid' | 'animate' | 'colors' | 'yScale' | 'yMin' | 'yMax';

export type AvailabilityState = 'checking' | 'available' | 'limited' | 'unavailable' | 'not-collected' | 'error';

export interface Availability {
  state: AvailabilityState;
  /** English reason sentence with {placeholders}; translated by the frame */
  reason?: string;
  reasonArgs?: Record<string, string | number>;
  /** "Instead: …" suggestion: a widget type id */
  instead?: string;
  /** pill text for limited state, e.g. '= CPU package' */
  pill?: string;
  /** optional action under the reason: an app route (e.g. '/settings?tab=geo') and/or a replacement widget type */
  action?: { label: string; to?: string; replaceWith?: string };
}

/** Inputs of the availability resolver (widgets/availability.ts). */
export interface AvailabilityInput {
  /** /api/sources list (undefined while loading) */
  sources: { id: string; state: 'ok' | 'degraded' | 'unavailable' | 'error' | 'stale' | 'pending'; label: string; reason?: string }[] | undefined;
  latest: <T = any>(topic: string) => T | undefined;
  settings: Record<string, unknown>;
  variant: string;
}

export interface WidgetRenderProps<S extends Record<string, unknown> = Record<string, unknown>> {
  item: WidgetItem;
  /** settings merged with the type defaults (never undefined keys) */
  settings: S;
  variant: string;
  /** range the widget should show: already resolved (dashboard range → nearest supported, §6.4) */
  range: WidgetRange;
  /** true when the resolved range differs from the dashboard range (frame shows the range pill) */
  rangeAdjusted: boolean;
  /** content reacts to the pointer (tooltips, sorting, hover) */
  interactive: boolean;
  /** content may navigate away (links, drill-down) */
  navigable: boolean;
  /** grid cells of the current device */
  size: { w: number; h: number; cols: number };
  device: Device;
  availability: Availability;
  /** set header extras (legend, pills) rendered by the frame on the right of the title */
  setHeaderExtra: (node: ReactNode) => void;
  /** report live freshness to the frame (live dot / stale) */
  setLive: (s: { live: boolean; ts: number | null; intervalMs?: number }) => void;
  /** report a status for the frame (critical glow in presentation, §8.3); optional for frames that do not support it */
  setStatus?: (s: 'ok' | 'warn' | 'crit' | null) => void;
}

export interface WidgetType<S extends Record<string, unknown> = Record<string, unknown>> {
  type: string;
  category: WidgetCategory;
  /** English display name (t() applied where shown) */
  name: string;
  /** one-line purpose (English) */
  description: string;
  icon: LucideIcon;
  /** 12-column desktop sizes (§7.1); scaled by layout/scale.ts for other column counts */
  size: { w: number; h: number; minW: number; minH: number };
  /** height in rows for Mobile Auto (key figures 2, lists 4, charts 4, map 5) */
  mobileH: number;
  /** display variants; first = default */
  variants: Option[];
  settings: SettingDef[];
  /** supported ranges, if the widget shows history; omitted = no time range */
  ranges?: WidgetRange[];
  /** /api/sources ids the widget depends on (for the generic availability check and the source footer) */
  sources: string[];
  /** human source name for the footer (English), e.g. 'network interfaces' */
  sourceLabel: string;
  /** expected update interval in ms for staleness (live widgets) */
  intervalMs?: number;
  /** specific availability rule (§6.5); return undefined to fall back to the generic source check */
  availability?: (input: AvailabilityInput) => Availability | undefined;
  /** default target of the header arrow in view mode (app route) */
  defaultLink?: string;
  /** frame without panel surface (Spacer, Divider, Header); a function decides per variant */
  bare?: boolean | ((variant: string) => boolean);
  /** frame header is not rendered by default (KPI-like, General widgets) */
  headerDefault?: 'shown' | 'compact' | 'hidden';
  /** search keywords for the library (English) */
  keywords?: string[];
  Component: ComponentType<WidgetRenderProps<S>>;
}
