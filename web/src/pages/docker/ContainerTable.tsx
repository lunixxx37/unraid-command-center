// Table view (DESIGN §7.7): status · name · image · CPU · RAM vs. limit · network ↓↑ · uptime · restarts · ports · IP · health · actions.
import { useMemo } from 'react';
import { useMedia } from '@/lib/hooks';
import { Bar, Copyable, DataTable, Dot, EmptyState, Tip, type Column } from '@/components/ui';
import * as f from '@/lib/format';
import { t, useLocale } from '@/i18n';
import type { Container } from '@/shell/types';
import { ContainerActions } from './ContainerCard';
import { netOf, portLabel, primaryIp, stateOf, uptimeSec, GROUP_RANK } from './model';

const dash = <span className="text-fg-4">–</span>;

export function ContainerTable({ rows, hostMem, now, selected, onOpen, onReset }: { rows: Container[]; hostMem: number | null; now: number; selected: string | null; onOpen: (c: Container, tab?: string) => void; onReset: () => void }) {
  const wide = useMedia('(min-width: 1920px)');
  const locale = useLocale();
  const columns = useMemo<Column<Container>[]>(
    () => [
      {
        key: 'status',
        header: t('Status'),
        width: '3.5rem',
        sort: (c) => GROUP_RANK[stateOf(c).group],
        cell: (c) => {
          const s = stateOf(c);
          return <Dot tone={s.tone} label={s.label} />;
        },
      },
      { key: 'name', header: t('Name'), sort: (c) => c.name.toLowerCase(), cell: (c) => <span className="font-medium text-fg-1">{c.name}</span>, title: (c) => c.name, mobile: 'primary' },
      ...(wide ? [{ key: 'image', header: 'Image', sort: (c: Container) => c.image, cell: (c: Container) => <span className="num text-xs">{c.image}</span>, title: (c: Container) => c.image }] : []),
      {
        key: 'cpu',
        header: 'CPU',
        align: 'right',
        width: '7rem',
        sort: (c) => c.cpu,
        cell: (c) =>
          c.state !== 'running' || c.cpu === null ? (
            dash
          ) : (
            <span className="inline-flex w-full items-center justify-end gap-2">
              <Bar value={Math.min(c.cpu, 100)} className="w-8" />
              <span className="w-12">{f.pct(c.cpu, true)}</span>
            </span>
          ),
      },
      {
        key: 'mem',
        header: 'RAM',
        align: 'right',
        width: '8rem',
        sort: (c) => c.mem,
        cell: (c) => {
          if (c.state !== 'running' || c.mem === null) return dash;
          const max = c.memLimit ?? hostMem;
          return (
            <Tip content={c.memLimit ? t('Limit {v}', { v: f.ram(c.memLimit) }) : t('no limit · share of host RAM')}>
              <span className="inline-flex w-full items-center justify-end gap-2">
                {max !== null && <Bar value={c.mem} max={max} warn={c.memLimit ? 85 : undefined} crit={c.memLimit ? 95 : undefined} className="w-8" />}
                <span className="w-14">{f.ram(c.mem)}</span>
              </span>
            </Tip>
          );
        },
        mobile: 'primary',
      },
      {
        key: 'net',
        header: t('Network ↓ ↑'),
        align: 'right',
        width: '7rem',
        sort: (c) => netOf(c),
        cell: (c) =>
          c.netShared ? (
            <Tip content={t('Host network: traffic cannot be separated from the host')}>
              <span className="hatch inline-block rounded-[var(--cc-radius-xs)] px-1.5 text-2xs text-fg-3">{t('Host network')}</span>
            </Tip>
          ) : c.state !== 'running' || c.netRx === null ? (
            dash
          ) : (
            <span className="flex flex-col text-2xs leading-4">
              <span>
                {f.rate(c.netRx)} <span style={{ color: 'var(--cc-series-1)' }}>↓</span>
              </span>
              <span>
                {f.rate(c.netTx)} <span style={{ color: 'var(--cc-series-2)' }}>↑</span>
              </span>
            </span>
          ),
      },
      {
        key: 'uptime',
        header: 'Uptime',
        align: 'right',
        width: '6.5rem',
        sort: (c) => uptimeSec(c, now),
        cell: (c) => {
          const u = uptimeSec(c, now);
          if (u !== null) return f.duration(u);
          return c.finishedAt ? <span className="text-fg-3">{f.relative(c.finishedAt, now)}</span> : dash;
        },
      },
      { key: 'restarts', header: t('Restarts'), align: 'right', width: '5.5rem', sort: (c) => c.restarts, cell: (c) => f.count(c.restarts) },
      {
        key: 'ports',
        header: 'Ports',
        width: '6rem',
        cell: (c) => {
          const p = c.ports.filter((x) => x.pub);
          return p.length ? <span className="num text-xs">{p.map(portLabel).join(' ')}</span> : dash;
        },
        title: (c) => c.ports.map(portLabel).join(', ') || undefined,
      },
      {
        key: 'ip',
        header: 'IP',
        width: '8rem',
        sort: (c) => primaryIp(c),
        cell: (c) => {
          const ip = primaryIp(c);
          return ip ? <Copyable value={ip} /> : dash;
        },
      },
      {
        key: 'health',
        header: 'Health',
        width: '5rem',
        sort: (c) => c.health,
        cell: (c) =>
          c.health && c.state === 'running' ? (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <Dot tone={c.health === 'healthy' ? 'ok' : c.health === 'unhealthy' ? 'warn' : 'info'} />
              {c.health === 'healthy' ? 'ok' : c.health === 'unhealthy' ? t('unhealthy') : t('starting')}
            </span>
          ) : (
            dash
          ),
      },
      { key: 'act', header: <span className="sr-only">{t('Actions')}</span>, width: '6rem', cell: (c) => <ContainerActions c={c} onLogs={() => onOpen(c, 'logs')} /> },
    ],
    [hostMem, now, onOpen, wide, locale],
  );
  return (
    <div className="overflow-x-auto">
      <div style={{ minWidth: wide ? '90rem' : '72rem' }}>
        <DataTable rows={rows} columns={columns} rowKey={(c) => c.name} onRowClick={(c) => onOpen(c)} selectedKey={selected} empty={<EmptyState title={t('No entries match this filter')} onReset={onReset} />} />
      </div>
    </div>
  );
}
