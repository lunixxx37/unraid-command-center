// "Does this widget follow the dashboard range?" — one rule for view mode's range switch and the editor's Range
// select (spec §4, §5.2, R2). A widget follows it when its range setting is shown for its current settings and
// variant (the setting's `when`) and its value (stored or default) is 'dashboard'. Widgets without a range setting,
// or whose range setting does not apply to the shown variant (e.g. a CPU stat), do not follow it.
import { allWidgets } from '../model/traverse';
import type { DashboardDoc, WidgetItem } from '../model/types';
import { getWidgetType } from './registry';

export function widgetFollowsDashboardRange(w: WidgetItem): boolean {
  const def = getWidgetType(w.type);
  const sd = def?.settings.find((s) => s.control.kind === 'range');
  if (!def || !sd) return false;
  const settings: Record<string, unknown> = {};
  for (const d of def.settings) settings[d.key] = d.default;
  for (const [k, v] of Object.entries(w.settings ?? {})) if (v !== undefined) settings[k] = v;
  const variant = w.variant && def.variants.some((x) => x.value === w.variant) ? w.variant : (def.variants[0]?.value ?? '');
  if (sd.when && !sd.when(settings, variant)) return false;
  const v = settings[sd.key];
  return v === undefined || v === null || v === 'dashboard';
}

/** At least one widget of the dashboard follows its range (the range switch / Range select is shown). */
export function docFollowsDashboardRange(doc: Pick<DashboardDoc, 'sections'> | null | undefined): boolean {
  return !!doc && allWidgets(doc).some(widgetFollowsDashboardRange);
}
