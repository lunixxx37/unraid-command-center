// Shared building blocks of the Overview widgets: props, settings schema, KPI tile, helper hooks.
import { Fragment, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Panel, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import { useHistory } from '@/lib/series';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { WidgetSettings } from './layouts';

export interface WidgetProps {
  /** Instance id in the grid */
  id: string;
  s: WidgetSettings;
  editing: boolean;
  /** Height in grid rows (null = stacked on a phone, height follows content) */
  rows: number | null;
  /** Width in grid columns (null = stacked) */
  cols: number | null;
}

/**
 * Setting labels and static option labels are English source strings; the settings popover translates them on render.
 * Option lists built by a function are evaluated on render and return already translated labels.
 */
export interface Opt { value: string; label: string }
export type SettingDef =
  | { key: string; label: string; kind: 'select'; options: Opt[] | (() => Opt[]); def: string }
  | { key: string; label: string; kind: 'toggle'; def: boolean }
  | { key: string; label: string; kind: 'multi'; options: Opt[] | (() => Opt[]); def: string[] | (() => string[]); max?: number };

export function settingValue<T>(s: WidgetSettings, def: SettingDef): T {
  const v = s[def.key];
  if (v !== undefined) return v as T;
  if (def.kind === 'multi') return (typeof def.def === 'function' ? def.def() : def.def) as T;
  return def.def as T;
}

/** Drill-down target only outside edit mode (§8.4 item 3). */
export function useGo(editing: boolean) {
  const nav = useNavigate();
  return (to: string) => {
    if (!editing) nav(to);
  };
}

// ---------- Thresholds from the alert rules (no invented limits) ----------
interface Rule { id: string; metric?: string | null; warn?: number | null; crit?: number | null }
let rulesCache: Rule[] | null = null;
let rulesPromise: Promise<Rule[]> | null = null;
export function useRuleThresholds(metric: string): { warn?: number; crit?: number } {
  const [rules, setRules] = useState<Rule[] | null>(rulesCache);
  useEffect(() => {
    if (rulesCache) return;
    rulesPromise ??= api
      .get<{ rules: Rule[] }>('/alerts/rules')
      .then((r) => (rulesCache = r.rules ?? []))
      .catch(() => {
        rulesPromise = null;
        return [] as Rule[];
      });
    let alive = true;
    void rulesPromise.then((r) => alive && setRules(r));
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => {
    const r = rules?.find((x) => x.metric === metric);
    return { warn: r?.warn ?? undefined, crit: r?.crit ?? undefined };
  }, [rules, metric]);
}

export function toneFor(v: number | null | undefined, th: { warn?: number; crit?: number }): 'ok' | 'warn' | 'crit' | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  if (th.crit !== undefined && v >= th.crit) return 'crit';
  if (th.warn !== undefined && v >= th.warn) return 'warn';
  return 'ok';
}

/** Sparkline data: last hour from history, then live from the topic. */
export function useSpark(key: string | null, topic: string, extract: (d: any) => number | null | undefined, n = 60): (number | null)[] {
  const h = useHistory(key ? [key] : [], '1h', topic, (d) => (key ? { [key]: extract(d) } : {}));
  return useMemo(() => (key ? (h.data[key] ?? []).slice(-n).map((p) => p[1]) : []), [h.data, key, n]);
}

// ---------- KPI tile (§6.2) ----------
export function KpiTile({ label, pill, value, spark, sub, live = true, stale, staleTs, onClick, stack, aside, wideValue }: { label: ReactNode; pill?: ReactNode; value: ReactNode; spark?: ReactNode; sub?: ReactNode; live?: boolean; stale?: boolean; staleTs?: number | null; onClick?: () => void; stack?: boolean; aside?: ReactNode; /** Value needs more width: the sparkline is dropped below 24 rem already */ wideValue?: boolean }) {
  return (
    <Panel headless live={live} stale={stale} staleTs={staleTs} onClick={onClick} className="h-full" bodyClassName="!p-0 flex min-h-0" style={stack ? { minHeight: '7.25rem' } : undefined}>
      <div className="@container flex min-h-0 w-full">
        <div className={`grid min-h-0 w-full grid-rows-[1rem_minmax(0,1fr)_auto] gap-x-3 px-4 py-3 ${!(spark || aside) ? 'grid-cols-1' : wideValue ? 'grid-cols-[minmax(0,1fr)_42%] @max-[24rem]:grid-cols-1' : 'grid-cols-[minmax(0,1fr)_42%] @max-[12rem]:grid-cols-1'}`}>
          <div className="ov-kpi-head col-span-full flex min-w-0 items-center gap-2">
            <span className="label-micro truncate">{label}</span>
            {stale && staleTs ? <Pill tone="warn" className="ml-auto">{t('As of {time}', { time: f.time(staleTs) })}</Pill> : pill ? <span className="ml-auto flex-none">{pill}</span> : null}
          </div>
          <div className="flex min-w-0 items-end self-end">{value}</div>
          {(spark || aside) && <div className={`row-start-2 col-start-2 min-w-0 self-end ${wideValue ? '@max-[24rem]:hidden' : '@max-[12rem]:hidden'}`}>{spark ?? aside}</div>}
          <div className="col-span-full mt-1 min-w-0 truncate text-xs text-fg-3">{sub}</div>
        </div>
      </div>
    </Panel>
  );
}

/**
 * How many fixed-height rows fit into the container? If the height is not enough, rows are dropped from the bottom (§8.2)
 * instead of showing a scrollbar. `null` (stack) = all.
 */
export function useFit(rowRem: number, enabled = true): [(el: HTMLDivElement | null) => void, number] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [n, setN] = useState(enabled ? 0 : Infinity);
  useLayoutEffect(() => {
    if (!enabled) {
      setN(Infinity);
      return;
    }
    if (!el) return;
    const calc = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setN(Math.max(0, Math.floor((el.clientHeight + 1) / (rowRem * rem))));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rowRem, enabled, el]);
  return [setEl, n];
}

/** Sub-line separator " · " */
export const Sep = () => <span className="text-fg-4"> · </span>;

/**
 * Translate an English template and fill {placeholders} with React nodes (keeps styled numbers inside translated sentences).
 * Example: tj('{n} running', { n: <span className="num">{3}</span> }).
 */
export function tj(en: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = t(en).split(/\{(\w+)\}/);
  return parts.map((p, i) => (i % 2 === 1 ? <Fragment key={i}>{p in nodes ? nodes[p] : `{${p}}`}</Fragment> : p));
}
