// Shared helpers of the Storage and Network widgets (W-NET): live reporting to the frame, header extras,
// pointer-aware tooltips, the Interface setting and its resolution, small layout pieces.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Tip } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { Iface, NetData } from '@/shell/types';
import type { Option, OptionsContext, SettingDef, WidgetRenderProps } from '../types';
import { SECTION, readSeriesColor, readStrings, resolveColor } from '../common';

// ---------------------------------------------------------------- frame reporting

/**
 * Reports live freshness to the frame. The setter is read from a ref, so a frame that passes a new function on
 * every render cannot cause an update loop; the report only runs when one of the values changes.
 */
export function useReportLive(setLive: WidgetRenderProps['setLive'], live: boolean, ts: number | null, intervalMs?: number) {
  const ref = useRef(setLive);
  ref.current = setLive;
  useEffect(() => {
    ref.current({ live, ts, intervalMs });
  }, [live, ts, intervalMs]);
}

/**
 * Sets a header extra (pill, small legend) while mounted. `sig` must change whenever the node's content changes.
 */
export function useHeaderExtra(setHeaderExtra: WidgetRenderProps['setHeaderExtra'], node: ReactNode, sig: string) {
  const ref = useRef(setHeaderExtra);
  ref.current = setHeaderExtra;
  const nodeRef = useRef(node);
  nodeRef.current = node;
  useEffect(() => {
    const set = ref.current;
    set(nodeRef.current ?? null);
    return () => set(null);
  }, [sig]);
}

/** Tooltip only where the content reacts to the pointer (§6.1 `interactive`). */
export function MaybeTip({ interactive, content, children }: { interactive: boolean; content: ReactNode; children: ReactElement }) {
  if (!interactive || content === null || content === undefined || content === '') return children;
  return <Tip content={content}>{children}</Tip>;
}

/** Content root of a widget: fills the frame body and is a size container for container queries. */
export function Body({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`@container flex h-full min-h-0 w-full min-w-0 flex-col ${className}`}>{children}</div>;
}

/**
 * Content size of an element in rem (ResizeObserver); 0 until measured. Divided by the root font size, not the
 * element's own: widget bodies inherit the 14 px body text, and em would overstate the room by 14 % (QA: the
 * Throughput label row was kept at 3×2 and overlapped the values).
 */
export function useElementSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const calc = () => {
      const rem = parseFloat(getComputedStyle(el.ownerDocument.documentElement).fontSize) || 16;
      const w = Math.floor((el.clientWidth / rem) * 4) / 4;
      const h = Math.floor((el.clientHeight / rem) * 4) / 4;
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

/** Small footer sentence at the bottom of a widget's content (source limitations, DS §6.20). */
export function FootNote({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mt-1.5 flex-none truncate text-2xs leading-4 text-fg-3 ${className}`}>{children}</div>;
}

/**
 * Split bar (segments without gaps, DS §6.3) whose segment tooltips only exist where the content is interactive.
 * `total` defaults to the sum of the parts.
 */
export function Split({ parts, total, interactive, height = '0.375rem', className = '' }: { parts: { value: number; color: string; label: string }[]; total?: number; interactive: boolean; height?: string; className?: string }) {
  const sum = total ?? parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  return (
    <div className={`flex w-full overflow-hidden rounded-[2px] bg-bg-2 ${className}`} style={{ height }} role="img" aria-label={parts.map((p) => p.label).join(' · ')}>
      {parts.map((p, i) => (
        <MaybeTip key={i} interactive={interactive} content={p.label}>
          <span style={{ width: `${sum ? (Math.max(0, p.value) / sum) * 100 : 0}%`, background: p.color, transition: 'width var(--cc-dur-value) var(--cc-ease-in-out)' }} />
        </MaybeTip>
      ))}
    </div>
  );
}

/** Classes that remove row hover backgrounds of `.cc-table` when the content is not interactive. */
export const NO_HOVER = '[&_tbody_tr:hover_td]:!bg-transparent';

/** Concrete colours of named series (`colors.<key>` setting or the given default reference). */
export function useSeriesColors(settings: Record<string, unknown>, slots: { key: string; def: string }[]): string[] {
  const theme = useChartTheme();
  const sig = slots.map((s) => `${s.key}=${String(settings[`colors.${s.key}`] ?? '')}`).join('|');
  return useMemo(() => slots.map((s, i) => resolveColor(readSeriesColor(settings, s.key, i) ?? s.def, theme, i)), [sig, theme]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Redraw throttle of a widget: its Update interval setting, but at most every 30 s while it only shows a history
 * longer than one hour (the chart does not move faster than its buckets; avoids redrawing long series every 2 s).
 */
export function redrawInterval(setting: unknown, longHistoryOnly: boolean): unknown {
  return longHistoryOnly ? 30_000 : setting;
}

/** Multi-select value: [] or 'auto' = automatic. */
export function readSelection(v: unknown): string[] | null {
  if (v === 'auto') return null;
  const list = readStrings(v);
  return list.length ? list : null;
}

/** Peak (maximum) of a series with its time. */
export function peakOf(pts: readonly [number, number | null][] | undefined): { v: number | null; ts: number | null } {
  let v: number | null = null;
  let ts: number | null = null;
  for (const [x, y] of pts ?? []) {
    if (y !== null && (v === null || y > v)) {
      v = y;
      ts = x;
    }
  }
  return { v, ts };
}

/** Time of a peak: time of day up to 24 h, otherwise weekday, date and time. */
export function peakTime(ts: number | null, spanMs: number): string {
  if (ts === null) return f.DASH;
  return spanMs <= 86400e3 ? f.timeShort(ts) : `${f.dateShort(ts)} ${f.timeShort(ts)}`;
}

// ---------------------------------------------------------------- interfaces

/** English words for interface kinds (translated where shown). */
export const KIND_WORD: Record<string, string> = {
  physical: 'Network adapter',
  bond: 'Bond',
  bridge: 'Bridge',
  'docker-bridge': 'Docker network',
  vm: 'VM',
  container: 'Container',
  shim: 'Shim (macvlan)',
  tunnel: 'Tunnel',
  loopback: 'Loopback',
  other: 'Other',
};

/** Interfaces offered in the Interface select (no loopback, no container veth). */
export function selectableIfaces(net: NetData | undefined): Iface[] {
  return (net?.ifaces ?? []).filter((i) => i.kind !== 'loopback' && i.kind !== 'container');
}

function ifaceOptions(ctx: OptionsContext): Option[] {
  const net = ctx.latest<NetData>('net');
  return [{ value: 'auto', label: 'Main interface', hint: net?.main ?? undefined }, ...selectableIfaces(net).map((i) => ({ value: i.name, label: i.name, hint: i.vm ? `VM ${i.vm}` : KIND_WORD[i.kind] ?? i.kind }))];
}

/** Interface select (§7.6): default "Main interface" (the server's choice in topic `net`, field `main`). */
export const IFACE_SETTING: SettingDef = { key: 'iface', tab: 'data', section: SECTION.source, label: 'Network interface', control: { kind: 'select', options: ifaceOptions }, default: 'auto' };

/** Multi-select of interfaces (Network Errors); empty = automatic. */
export const IFACES_SETTING: SettingDef = {
  key: 'ifaces',
  tab: 'data',
  section: SECTION.source,
  label: 'Interfaces',
  help: 'Automatic: the main interface for the counters, every adapter, bridge, Docker and VM interface for the list.',
  control: { kind: 'multi', options: (ctx) => ifaceOptions(ctx).slice(1), auto: true },
  default: [],
};

export interface ResolvedIface {
  /** chosen interface name (null while the payload or the main interface is unknown) */
  name: string | null;
  iface: Iface | undefined;
  /** a fixed interface was chosen that the payload does not list */
  missing: boolean;
  /** the main interface is used */
  auto: boolean;
}

/** Interface of a widget: the setting, or the server's main interface. */
export function resolveIface(net: NetData | undefined, setting: unknown): ResolvedIface {
  const fixed = typeof setting === 'string' && setting && setting !== 'auto' ? setting : null;
  const name = fixed ?? net?.main ?? selectableIfaces(net).find((i) => i.kind === 'physical')?.name ?? null;
  const iface = name ? net?.ifaces.find((i) => i.name === name) : undefined;
  return { name, iface, missing: !!net && !!fixed && !iface, auto: !fixed };
}

/** Human-readable link speed: 2500 → "2.5 GbE". */
export function linkLabel(mbit: number | null | undefined): string | null {
  if (!mbit) return null;
  if (mbit >= 1000) return `${f.dec(mbit / 1000, mbit % 1000 ? 1 : 0)} GbE`;
  return `${f.int(mbit)} Mbit/s`;
}

/** Owner text of an interface row ("Main interface", "VM win11", "Docker network" …), translated. */
export function ifaceOwner(i: Iface, main: string | null | undefined): string {
  if (i.vm) return t('VM {name}', { name: i.vm });
  if (i.kind === 'docker-bridge') return i.name === 'docker0' ? t('Docker (default network)') : t('Docker (custom network)');
  if (i.kind === 'container') return t('Container');
  if (i.name === main) return t('Main interface');
  return KIND_WORD[i.kind] ? t(KIND_WORD[i.kind]) : i.kind;
}
