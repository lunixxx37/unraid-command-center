// Running Containers `dkr.running` (spec §7.8): list of containers with key figures. Read-only (no actions).
import { useLayoutEffect, useMemo, useState } from 'react';
import { ListOrdered } from 'lucide-react';
import { Pill } from '@/components/ui';
import { useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import { EmptyNone, FitRows, intervalSetting, MoreLine, readEnum, readStrings, StatusLead, WidgetSkeleton } from '../common';
import { forVariants } from '../common/settings';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, countSetting, readCount, useGo, useReportLive } from '../geo/shared';
import { containerOptions, DOCKER_MS, matrixTone, netOf, readSort, sortContainers, SORT_OPTIONS, stateOf, uptimeOf, type DockerPayload } from './shared';

type Column = 'cpu' | 'mem' | 'net' | 'uptime';
const COLUMNS: readonly Column[] = ['cpu', 'mem', 'net', 'uptime'];
type Filter = 'all' | 'running' | 'selected';

const VARIANTS: Option[] = [
  { value: 'compact-list', label: 'Compact list' },
  { value: 'cards', label: 'Cards' },
  { value: 'status-only', label: 'Status only' },
];

const SETTINGS: SettingDef[] = [
  { key: 'sort', tab: 'data', section: 'Source', label: 'Sort', control: { kind: 'select', options: SORT_OPTIONS }, default: 'cpu' },
  countSetting('rows', 'Rows', 8, 3, 30),
  {
    key: 'columns',
    tab: 'data',
    section: 'Source',
    label: 'Columns',
    control: {
      kind: 'multi',
      options: [
        { value: 'cpu', label: 'CPU' },
        { value: 'mem', label: 'RAM' },
        { value: 'net', label: 'Network' },
        { value: 'uptime', label: 'Uptime' },
      ],
      max: 3,
    },
    default: ['cpu', 'mem'],
    when: forVariants(['compact-list', 'cards']),
  },
  {
    key: 'filter',
    tab: 'data',
    section: 'Source',
    label: 'Filter',
    control: {
      kind: 'segmented',
      options: [
        { value: 'all', label: 'All' },
        { value: 'running', label: 'Running' },
        { value: 'selected', label: 'Selected' },
      ],
    },
    default: 'running',
  },
  { key: 'containers', tab: 'data', section: 'Source', label: 'Selected containers', control: { kind: 'multi', options: containerOptions }, default: [], when: (s) => s.filter === 'selected' },
  intervalSetting(DOCKER_MS),
];

/** Columns and rows of fixed-size cards that fit the element (ResizeObserver). */
function useGridFit(minColRem: number, rowRem: number, gapRem: number): [(el: HTMLElement | null) => void, { cols: number; rows: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [fit, setFit] = useState({ cols: 1, rows: 1 });
  useLayoutEffect(() => {
    if (!el) return;
    const calc = () => {
      const rem = parseFloat(getComputedStyle(el).fontSize) || 16;
      const cols = Math.max(1, Math.floor((el.clientWidth + gapRem * rem) / ((minColRem + gapRem) * rem)));
      const rows = Math.max(1, Math.floor((el.clientHeight + gapRem * rem) / ((rowRem + gapRem) * rem)));
      setFit((o) => (o.cols === cols && o.rows === rows ? o : { cols, rows }));
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, minColRem, rowRem, gapRem]);
  return [setEl, fit];
}

function cell(c: Container, col: Column, now: number): string {
  switch (col) {
    case 'cpu':
      return f.pct(c.cpu, true);
    case 'mem':
      return f.ram(c.mem);
    case 'net':
      return c.netShared ? '–' : f.rate(netOf(c));
    case 'uptime': {
      const u = uptimeOf(c, now);
      return u === null ? '–' : f.duration(u);
    }
  }
}

const COL_LABEL: Record<Column, string> = { cpu: 'CPU', mem: 'RAM', net: 'Network', uptime: 'Uptime' };

function RunningWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant } = p;
  const sort = readSort(settings.sort);
  const rows = readCount(settings.rows, 8, 3, 30);
  const filter = readEnum<Filter>(settings.filter, ['all', 'running', 'selected'], 'running');
  const selKey = readStrings(settings.containers).join('\u0000');
  const colKey = (Array.isArray(settings.columns) ? readStrings(settings.columns).filter((c): c is Column => (COLUMNS as readonly string[]).includes(c)) : ['cpu', 'mem']).slice(0, 3).join(',');
  const cols = useMemo(() => colKey.split(',').filter(Boolean) as Column[], [colKey]);
  const go = useGo(navigable);
  const now = useNowCoarse();
  const { data, ts } = useThrottledTopic<DockerPayload>('docker', settings.interval);
  useReportLive(p.setLive, true, ts, DOCKER_MS);

  const minute = Math.floor(now / 60_000);
  const list = useMemo(() => {
    const all = data?.containers ?? [];
    const sel = new Set(selKey.split('\u0000').filter(Boolean));
    const filtered = all.filter((c) => (filter === 'running' ? c.state === 'running' : filter === 'selected' ? sel.has(c.name) : true));
    return sortContainers(filtered, sort, minute * 60_000);
  }, [data, filter, selKey, sort, minute]);
  const [cardRef, cardFit] = useGridFit(8.5, 4, 0.5);

  if (!data) return <WidgetSkeleton shape="list" />;
  if (!list.length)
    return (
      <Content interactive={interactive}>
        <EmptyNone title={filter === 'selected' ? t('No containers selected') : t('No running containers')} />
      </Content>
    );
  const open = go ? (c: Container) => go(`/docker?c=${encodeURIComponent(c.name)}`) : undefined;
  const lead = (c: Container) => <StatusLead tone={matrixTone(c)} label={stateOf(c).label} />;

  if (variant === 'status-only') {
    return (
      <Content interactive={interactive}>
        <FitRows
          items={list}
          max={rows}
          row={(c) => {
            const st = stateOf(c);
            return (
              <li key={c.id} className={`grid h-[1.875rem] grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-2.5 text-sm ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={open ? () => open(c) : undefined}>
                {lead(c)}
                <span className="truncate text-fg-1">{c.name}</span>
                <Pill tone={st.tone} icon={false}>
                  {st.label}
                </Pill>
              </li>
            );
          }}
        />
      </Content>
    );
  }

  if (variant === 'cards') {
    // Cards (min 8.5 rem wide, 4 rem high, 0.5 rem gap) in as many columns and rows as fit; the rest is dropped.
    const maxCards = Math.max(1, Math.min(rows, cardFit.cols * cardFit.rows));
    const shown = list.slice(0, maxCards);
    return (
      <Content interactive={interactive}>
        <div ref={cardRef} className="grid min-h-0 flex-1 auto-rows-[4rem] grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-2 overflow-hidden">
          {shown.map((c) => {
            const st = stateOf(c);
            return (
              <div key={c.id} className={`cc-panel-inset flex min-w-0 flex-col justify-between px-2.5 py-2 ${open ? 'cursor-pointer hover:bg-surface-2' : ''}`} onClick={open ? () => open(c) : undefined}>
                <div className="flex min-w-0 items-center gap-1.5">
                  {lead(c)}
                  <span className="truncate text-sm text-fg-1">{c.name}</span>
                </div>
                {st.group === 'running' ? (
                  <div className="num flex min-w-0 gap-2 truncate text-xs text-fg-2">
                    {cols.map((col) => (
                      <span key={col} className="truncate">
                        <span className="text-fg-3">{col === 'net' || col === 'uptime' ? t(COL_LABEL[col]) : COL_LABEL[col]} </span>
                        {cell(c, col, now)}
                      </span>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs" style={{ color: st.group === 'error' ? 'var(--cc-crit-text)' : 'var(--cc-text-3)' }}>
                    {st.label}
                    {c.exitCode !== null && st.group === 'error' ? ` · exit ${c.exitCode}` : ''}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <MoreLine n={list.length - shown.length} />
      </Content>
    );
  }

  // Compact list
  return (
    <Content interactive={interactive}>
      <FitRows
        items={list}
        max={rows}
        row={(c) => {
          const st = stateOf(c);
          const running = st.group === 'running' || c.state === 'running';
          return (
            <li
              key={c.id}
              className={`grid h-[1.875rem] items-center gap-2.5 text-sm ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`}
              style={{ gridTemplateColumns: `0.5rem minmax(0,1fr) repeat(${cols.length}, auto)` }}
              onClick={open ? () => open(c) : undefined}
            >
              {lead(c)}
              <span className="truncate text-fg-1">{c.name}</span>
              {running ? (
                cols.map((col, i) => (
                  <span key={col} className={`num text-right ${i === 0 ? 'text-fg-1' : 'text-fg-2'} ${i >= 1 ? '@max-[16rem]:hidden' : ''} ${i >= 2 ? '@max-[22rem]:hidden' : ''}`}>
                    {cell(c, col, now)}
                  </span>
                ))
              ) : (
                <span className="text-right text-xs" style={{ gridColumn: `span ${cols.length}`, color: st.group === 'error' ? 'var(--cc-crit-text)' : 'var(--cc-text-3)' }}>
                  {c.exitCode !== null && st.group === 'error' ? `exit ${c.exitCode}` : st.label}
                </span>
              )}
            </li>
          );
        }}
      />
    </Content>
  );
}

export const dkrRunning: WidgetType = {
  type: 'dkr.running',
  category: 'docker',
  name: 'Running Containers',
  description: 'List of containers with key figures.',
  icon: ListOrdered,
  size: { w: 4, h: 4, minW: 3, minH: 3 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  sources: ['docker.api'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'containers', 'list', 'cpu', 'ram', 'top'],
  Component: RunningWidget,
};
