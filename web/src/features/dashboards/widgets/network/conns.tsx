// Active Connections (net.conns), spec §7.6: number and kind of open connections.
// Variants: count with sparkline · split (inbound · outbound · external) · table of connections (≥ 6 × 4).
// Counts are established, non-loopback connections (topic conns.summary); the table reads topic `conns`, backfilled
// once from /api/network/connections. The column "Volume" is hatched: it cannot be recorded (DS §12.2).
import { useMemo } from 'react';
import { ArrowLeft, ArrowLeftRight, ArrowRight, Cable, CircleSlash } from 'lucide-react';
import { Pill, Sparkline } from '@/components/ui';
import { t } from '@/i18n';
import * as f from '@/lib/format';
import type { ConnSummary } from '@/shell/types';
import type { Conn, ConnsResp, ConnsTopic } from '@/pages/network/types';
import { useSharedApi, useSharedHistory, useThrottledTopic } from '../../data';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { BigValue, EmptyNone, intervalSetting, MoreLine, StatLayout, SubLine, useFitRows, WidgetSkeleton } from '../common';
import { Body, MaybeTip, Split, useReportLive, useSeriesColors } from './kit';

type Scope = 'all' | 'external';
type Sort = 'newest' | 'direction' | 'service' | 'port';

const SETTINGS: SettingDef[] = [
  {
    key: 'scope',
    tab: 'data',
    section: 'Source',
    label: 'Scope',
    control: {
      kind: 'segmented',
      options: [
        { value: 'all', label: 'All' },
        { value: 'external', label: 'External only' },
      ],
    },
    default: 'all',
  },
  {
    key: 'sort',
    tab: 'data',
    section: 'Table',
    label: 'Sort by',
    control: {
      kind: 'select',
      options: [
        { value: 'newest', label: 'Newest first' },
        { value: 'direction', label: 'Direction' },
        { value: 'service', label: 'Service or container' },
        { value: 'port', label: 'Port' },
      ],
    },
    default: 'newest',
    when: (_s, v) => v === 'table',
  },
  { key: 'rows', tab: 'data', section: 'Table', label: 'Rows', help: 'At most this many rows; a smaller widget shows fewer.', control: { kind: 'stepper', min: 3, max: 50, step: 1 }, default: 12, when: (_s, v) => v === 'table' },
  intervalSetting(5000),
];

const ep = (ip: string, port: number) => (ip.includes(':') ? `[${ip}]:${port}` : `${ip}:${port}`);
const svcPort = (c: Conn) => (c.dir === 'in' ? c.lport : c.rport);

function DirGlyph({ dir }: { dir: Conn['dir'] }) {
  if (dir === 'in') return <ArrowLeft className="size-3.5" style={{ color: 'var(--cc-series-1)' }} aria-label={t('in')} />;
  if (dir === 'out') return <ArrowRight className="size-3.5" style={{ color: 'var(--cc-series-2)' }} aria-label={t('out')} />;
  return <ArrowLeftRight className="size-3.5 text-fg-3" aria-label={t('local')} />;
}

const COLS = 'grid grid-cols-[1.25rem_minmax(0,1.3fr)_3.5rem_minmax(0,1fr)_4.5rem] @max-[30rem]:grid-cols-[1.25rem_minmax(0,1.3fr)_3.5rem_minmax(0,1fr)] @[40rem]:grid-cols-[1.25rem_minmax(0,1.3fr)_3.5rem_minmax(0,1fr)_4.5rem_6rem] items-center gap-x-2.5';

function ConnTable({ rows, max, ts, interactive, volReason }: { rows: Conn[]; max: number; ts: number; interactive: boolean; volReason: string }) {
  const [ref, fits] = useFitRows();
  const room = Math.min(max, fits);
  const shown = rows.slice(0, rows.length > room ? Math.max(0, room - 1) : room);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`${COLS} h-[1.875rem] flex-none border-b border-line-2 text-2xs font-medium tracking-wide text-fg-3 uppercase`}>
        <span />
        <span className="truncate">{t('Peer')}</span>
        <span className="truncate text-right">Port</span>
        <span className="truncate">{t('Service/container')}</span>
        <span className="truncate text-right @max-[30rem]:hidden">{t('Age')}</span>
        <MaybeTip interactive={interactive} content={t('Per-connection data volume cannot be measured. {reason}', { reason: volReason })}>
          <span className="hatch hidden h-full items-center gap-1 truncate px-1 @[40rem]:flex">
            <CircleSlash className="size-3 flex-none" aria-hidden />
            {t('Volume')}
          </span>
        </MaybeTip>
      </div>
      <div ref={ref} className="min-h-0 flex-1 overflow-hidden">
        <ul>
          {shown.map((c) => (
            <li key={`${c.proto}|${c.lip}:${c.lport}|${c.rip}:${c.rport}|${c.owner}`} className={`${COLS} h-[1.875rem] border-b border-line-1 text-sm ${interactive ? 'hover:bg-surface-2' : ''}`}>
              <DirGlyph dir={c.dir} />
              <span className="num truncate text-fg-1" title={interactive ? ep(c.rip, c.rport) : undefined}>
                {ep(c.rip, c.rport)}
              </span>
              <span className="num truncate text-right text-fg-2">{svcPort(c)}</span>
              <span className="truncate text-fg-2">{c.service ?? c.owner}</span>
              <span className="num truncate text-right text-xs text-fg-3 @max-[30rem]:hidden">{f.duration((ts - c.firstSeen) / 1000)}</span>
              <span className="hatch hidden h-full @[40rem]:block" aria-hidden />
            </li>
          ))}
        </ul>
        <MoreLine n={rows.length - shown.length} />
      </div>
    </div>
  );
}

function Conns({ settings, variant, size, interactive, setLive }: WidgetRenderProps) {
  const scope: Scope = settings.scope === 'external' ? 'external' : 'all';
  const { data: sum, ts } = useThrottledTopic<ConnSummary>('conns.summary', settings.interval);
  // The table needs at least 6 × 4 cells of the 12-column grid.
  const tableFits = (size.w / size.cols) * 12 >= 6 && size.h >= 4;
  const isTable = variant === 'table' && tableFits;
  const topic = useThrottledTopic<ConnsTopic>(isTable ? 'conns' : '__none', settings.interval);
  const rest = useSharedApi<ConnsResp>(isTable && !topic.data ? '/network/connections' : null);
  const key = scope === 'external' ? 'conns.public' : 'conns.established';
  const keys = useMemo(() => [key], [key]);
  const extract = useMemo(() => (s: ConnSummary) => ({ [key]: scope === 'external' ? s.public : s.total }), [key, scope]);
  const spark = useSharedHistory<ConnSummary>(keys, '1h', { topic: 'conns.summary', extract, enabled: variant === 'count-with-sparkline' || !variant });
  const [inCol, outCol] = useSeriesColors(settings, [
    { key: 'in', def: 'role:primary' },
    { key: 'out', def: 'role:secondary' },
  ]);
  useReportLive(setLive, true, isTable ? (topic.ts ?? ts) : ts, 5000);

  const all = topic.data?.conns ?? rest.data?.conns;
  const rows = useMemo(() => {
    if (!isTable || !all) return [];
    const list = all.filter((c) => c.state === 'ESTABLISHED' && c.scope !== 'loopback' && (scope === 'all' || c.scope === 'public'));
    const sort = (settings.sort as Sort) ?? 'newest';
    const by: Record<Sort, (a: Conn, b: Conn) => number> = {
      newest: (a, b) => b.firstSeen - a.firstSeen,
      direction: (a, b) => a.dir.localeCompare(b.dir) || b.firstSeen - a.firstSeen,
      service: (a, b) => (a.service ?? a.owner).localeCompare(b.service ?? b.owner) || b.firstSeen - a.firstSeen,
      port: (a, b) => svcPort(a) - svcPort(b),
    };
    return list.sort(by[sort] ?? by.newest);
  }, [isTable, all, scope, settings.sort]);
  const sparkData = useMemo(() => (spark.series[key]?.avg ?? []).slice(-90).map((p) => p[1]), [spark.series, key]);

  if (isTable) {
    if (!all) return <WidgetSkeleton shape="list" rows={6} />;
    if (!rows.length) return <EmptyNone title={scope === 'external' ? t('No external connections') : t('No connections reported')} />;
    const volReason = sum?.volume?.reason ?? rest.data?.volume?.reason ?? t('conntrack accounting is disabled on the server. Command Center does not change server settings.');
    const max = typeof settings.rows === 'number' ? settings.rows : 12;
    return (
      <Body>
        <ConnTable rows={rows} max={max} ts={topic.data?.ts ?? Date.now()} interactive={interactive} volReason={volReason} />
      </Body>
    );
  }

  if (!sum) return <WidgetSkeleton shape="value" />;
  const count = scope === 'external' ? sum.public : sum.total;
  const sub = <SubLine parts={[t('{in} in · {out} out · {ext} external', { in: f.count(sum.inbound), out: f.count(sum.outbound), ext: f.count(sum.public) })]} />;
  const smallPill =
    variant === 'table' && !tableFits ? (
      <MaybeTip interactive={interactive} content={t('The table needs at least 6 × 4 cells.')}>
        <span>
          <Pill tone="off" icon={false}>
            {t('Table from 6 × 4')}
          </Pill>
        </span>
      </MaybeTip>
    ) : undefined;

  if (variant === 'split') {
    return (
      <StatLayout
        label={scope === 'external' ? t('external') : undefined}
        value={<BigValue value={count} quantity="count" />}
        sub={
          <div className="flex flex-col gap-1.5">
            <Split
              interactive={interactive}
              parts={[
                { value: sum.inbound, color: inCol, label: `← ${t('in')} ${f.count(sum.inbound)}` },
                { value: sum.outbound, color: outCol, label: `→ ${t('out')} ${f.count(sum.outbound)}` },
              ]}
            />
            <div className="flex flex-wrap gap-x-3 text-xs text-fg-3">
              <span>
                <span style={{ color: inCol }}>←</span> {t('in')} <span className="num text-fg-1">{f.count(sum.inbound)}</span>
              </span>
              <span>
                <span style={{ color: outCol }}>→</span> {t('out')} <span className="num text-fg-1">{f.count(sum.outbound)}</span>
              </span>
              <span>
                {t('external')} <span className="num text-fg-1">{f.count(sum.public)}</span>
              </span>
            </div>
          </div>
        }
      />
    );
  }

  return (
    <StatLayout
      label={scope === 'external' ? t('external') : undefined}
      pill={smallPill}
      value={<BigValue value={count} quantity="count" minCh={3} />}
      aside={sparkData.length > 1 ? <Sparkline data={sparkData} color={inCol} height={2.25} points={90} intervalMs={5000} ariaLabel={t('Connections, last minutes')} /> : undefined}
      sub={sub}
    />
  );
}

export const netConns: WidgetType = {
  type: 'net.conns',
  category: 'network',
  name: 'Active Connections',
  description: 'Number and kind of open connections.',
  icon: Cable,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: [
    { value: 'count-with-sparkline', label: 'Count with sparkline' },
    { value: 'split', label: 'Split (inbound · outbound · external)' },
    { value: 'table', label: 'Table of connections', hint: 'from 6 × 4' },
  ],
  settings: SETTINGS,
  sources: ['net.conns'],
  sourceLabel: 'connections',
  intervalMs: 5000,
  defaultLink: '/network?tab=conns',
  keywords: ['connections', 'conns', 'sockets', 'tcp', 'established', 'external'],
  Component: Conns,
};
