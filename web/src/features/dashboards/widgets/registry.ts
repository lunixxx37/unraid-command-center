// Widget registry: collects the WidgetType arrays exported by every category folder (widgets/<category>/index.ts).
// A category module exports one or more arrays of WidgetType (any export name). Order: WIDGET_CATEGORIES, then file order.
import type { WidgetCategory, WidgetType } from './types';
import { WIDGET_CATEGORIES } from './types';

const modules = import.meta.glob<Record<string, unknown>>('./*/index.ts', { eager: true });

function isWidgetType(x: unknown): x is WidgetType {
  return !!x && typeof x === 'object' && typeof (x as WidgetType).type === 'string' && typeof (x as WidgetType).Component === 'function';
}

const all: WidgetType[] = [];
for (const mod of Object.values(modules)) {
  for (const exp of Object.values(mod)) {
    if (Array.isArray(exp)) for (const w of exp) if (isWidgetType(w)) all.push(w);
  }
}
const order = (c: WidgetCategory) => WIDGET_CATEGORIES.indexOf(c);
all.sort((a, b) => order(a.category) - order(b.category));

const byType = new Map<string, WidgetType>();
for (const w of all) {
  if (byType.has(w.type)) console.warn(`[dashboards] duplicate widget type ${w.type}`);
  byType.set(w.type, w);
}

/** All registered widget types, ordered by category. */
export const WIDGETS: readonly WidgetType[] = all;

export function getWidgetType(type: string): WidgetType | undefined {
  return byType.get(type);
}

export function isKnownWidgetType(type: string): boolean {
  return byType.has(type);
}

/** Defaults for normalizeDoc (model/validate.ts ctx.typeDefaults). */
export function widgetTypeDefaults(type: string): { settings: Record<string, unknown>; size: { w: number; h: number; minW: number; minH: number } } | undefined {
  const w = byType.get(type);
  if (!w) return undefined;
  const settings: Record<string, unknown> = {};
  for (const s of w.settings) settings[s.key] = s.default;
  return { settings, size: w.size };
}

export function widgetsByCategory(): Record<WidgetCategory, WidgetType[]> {
  const out = Object.fromEntries(WIDGET_CATEGORIES.map((c) => [c, [] as WidgetType[]])) as Record<WidgetCategory, WidgetType[]>;
  for (const w of all) out[w.category].push(w);
  return out;
}
