// Docker (DESIGN §7.7): key figures, cards/table, filters, sorting, details drawer, actions with confirmation.
import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { LayoutGrid, Rows3 } from 'lucide-react';
import { Chip, EmptyState, ErrorState, NaValue, PageHeader, Panel, SearchInput, Segmented, Skeleton, SourcePill, StatusMatrix, Value } from '@/components/ui';
import { useApi, useDebounced, useMedia } from '@/lib/hooks';
import { useIsStale, useNowCoarse, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { SourceQ } from '@/components/ui/states';
import type { Container, CpuData, MemData } from '@/shell/types';
import { ActionProvider, useActions } from './docker/actions';
import { ContainerCard, ContainerRow } from './docker/ContainerCard';
import { ContainerTable } from './docker/ContainerTable';
import { ContainerDrawer, type DrawerTab } from './docker/ContainerDrawer';
import { matches, sortContainers, sortOptions, stateOf, type Group, type SortKey } from './docker/model';

type Filter = 'all' | Group;
type View = 'cards' | 'table';
interface DockerPayload { containers: Container[]; q: SourceQ }

export default function Docker() {
  const [params, setParams] = useSearchParams();
  const topic = useTopic<DockerPayload>('docker');
  const rest = useApi<DockerPayload>(topic.data ? null : '/docker/containers');
  const data = topic.data ?? rest.data;
  const stale = useIsStale(topic.ts, 2000);
  const containers = data?.containers ?? [];

  const set = useCallback(
    (patch: Record<string, string | null>, replace = true) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          for (const [k, v] of Object.entries(patch)) v === null || v === '' ? n.delete(k) : n.set(k, v);
          return n;
        },
        { replace },
      ),
    [setParams],
  );

  const qRaw = params.get('q') ?? '';
  const q = useDebounced(qRaw, 200);
  const filter = (params.get('f') as Filter) || 'all';
  const sort = (params.get('sort') as SortKey) || 'name';
  const view = (params.get('view') as View) || 'cards';
  const selName = params.get('c');
  const tab = (params.get('tab') as DrawerTab) || 'overview';
  const mobile = useMedia('(max-width: 639px)');
  const now = useNowCoarse();
  const hostMem = useTopic<MemData>('mem').data?.total ?? null;

  const counts = useMemo(() => {
    const n = { all: containers.length, running: 0, stopped: 0, error: 0 };
    for (const c of containers) n[stateOf(c).group]++;
    return n;
  }, [containers]);

  const rows = useMemo(() => sortContainers(containers.filter((c) => (filter === 'all' || stateOf(c).group === filter) && matches(c, q)), sort, now), [containers, filter, q, sort, now]);
  const selected = selName ? containers.find((c) => c.name === selName || c.id === selName) ?? null : null;
  const open = useCallback((c: Container, tb?: string) => set({ c: c.name, tab: tb && tb !== 'overview' ? tb : null }, false), [set]);
  const reset = () => set({ q: null, f: null });

  const chips = (
    <div className="flex flex-none items-center gap-1.5">
      <Chip active={filter === 'all'} count={counts.all} onClick={() => set({ f: null })}>{t('All')}</Chip>
      <Chip active={filter === 'running'} count={counts.running} onClick={() => set({ f: 'running' })}>{t('Running')}</Chip>
      <Chip active={filter === 'stopped'} count={counts.stopped} onClick={() => set({ f: 'stopped' })}>{t('Stopped')}</Chip>
      <Chip active={filter === 'error'} count={counts.error} onClick={() => set({ f: 'error' })}>{t('Errors')}</Chip>
    </div>
  );

  return (
    <ActionProvider containers={containers}>
      <PaletteAction containers={containers} action={params.get('action')} name={selName} clear={() => set({ action: null })} />
      <PageHeader title="Docker" sub={data ? t('{running} running · {stopped} stopped · {error} errors', { running: f.count(counts.running), stopped: f.count(counts.stopped), error: f.count(counts.error) }) : undefined}>
        <SearchInput value={qRaw} onChange={(v) => set({ q: v })} placeholder={t('Search containers …')} pageSearch className="w-56 flex-none max-sm:flex-1" />
        {!mobile && chips}
        {!mobile && (
          <>
            <Segmented value={sort} options={sortOptions()} onChange={(v) => set({ sort: v === 'name' ? null : v })} label={t('Sort')} />
            <Segmented
              value={view}
              options={[
                { value: 'cards', label: <LayoutGrid className="size-3.5" aria-label={t('Cards')} />, title: t('Cards') },
                { value: 'table', label: <Rows3 className="size-3.5" aria-label={t('Table')} />, title: t('Table') },
              ]}
              onChange={(v) => set({ view: v === 'cards' ? null : v })}
              label={t('View')}
            />
          </>
        )}
      </PageHeader>

      {rest.error && !data ? (
        <Panel title="Container">
          <ErrorState reason={t('The container list could not be loaded.')} detail={rest.error.message} onRetry={rest.reload} />
        </Panel>
      ) : (
        <div className="cc-page-enter flex flex-col gap-[var(--cc-gap)]">
          {mobile && <div className="-mx-1 -mt-1 overflow-x-auto px-1 pb-0.5">{chips}</div>}
          <Kpis containers={containers} loading={!data} stale={stale} staleTs={topic.ts} q={data?.q} />
          {data?.q?.state === 'error' && (
            <Panel title="Docker API">
              <ErrorState reason={data.q.reason} detail={data.q.detail} />
            </Panel>
          )}
          {!data ? (
            <div className="grid grid-cols-1 gap-[var(--cc-gap)] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {Array.from({ length: 8 }, (_, i) => (
                <Skeleton key={i} className="h-52" />
              ))}
            </div>
          ) : mobile ? (
            <Panel title="Container" meta={t('{n} of {total}', { n: f.count(rows.length), total: f.count(containers.length) })} live stale={stale} staleTs={topic.ts} flush>
              {rows.length ? rows.map((c) => <ContainerRow key={c.id} c={c} onOpen={() => open(c)} />) : <EmptyState title={t('No entries match this filter')} onReset={reset} />}
            </Panel>
          ) : view === 'table' ? (
            <Panel title="Container" meta={t('{n} of {total}', { n: f.count(rows.length), total: f.count(containers.length) })} live stale={stale} staleTs={topic.ts} flush>
              <ContainerTable rows={rows} hostMem={hostMem} now={now} selected={selected?.name ?? null} onOpen={open} onReset={reset} />
            </Panel>
          ) : rows.length ? (
            <CardGrid rows={rows} now={now} hostMem={hostMem} onOpen={open} />
          ) : (
            <Panel>
              <EmptyState title={t('No entries match this filter')} condition={q ? t('Search “{q}”', { q }) : undefined} onReset={reset} />
            </Panel>
          )}
        </div>
      )}

      {selected && <ContainerDrawer c={selected} tab={tab} onTab={(tb) => set({ tab: tb === 'overview' ? null : tb })} onClose={() => set({ c: null, tab: null }, false)} />}
    </ActionProvider>
  );
}

function CardGrid({ rows, now, hostMem, onOpen }: { rows: Container[]; now: number; hostMem: number | null; onOpen: (c: Container, t?: string) => void }) {
  return (
    <div className="grid grid-cols-1 gap-[var(--cc-gap)] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
      {rows.map((c) => (
        <ContainerCard key={c.id} c={c} hostMem={hostMem} now={now} onOpen={() => onOpen(c)} onLogs={() => onOpen(c, 'logs')} />
      ))}
    </div>
  );
}

/** Key figures (§7.7): running · CPU of all containers · RAM · network · docker.img. */
function Kpis({ containers, loading, stale, staleTs, q }: { containers: Container[]; loading: boolean; stale: boolean; staleTs: number | null; q?: SourceQ }) {
  const cpu = useTopic<CpuData>('cpu');
  const mem = useTopic<MemData>('mem');
  const running = containers.filter((c) => c.state === 'running');
  const sumCpu = running.reduce((a, c) => a + (c.cpu ?? 0), 0);
  const anyCpu = running.some((c) => c.cpu !== null);
  const threads = cpu.data?.threads ?? null;
  const hostShare = anyCpu && threads ? sumCpu / threads : null;
  const sumMem = running.reduce((a, c) => a + (c.mem ?? 0), 0);
  const anyMem = running.some((c) => c.mem !== null);
  const sep = running.filter((c) => !c.netShared && c.netRx !== null);
  const rx = sep.length ? sep.reduce((a, c) => a + (c.netRx ?? 0), 0) : null;
  const tx = sep.length ? sep.reduce((a, c) => a + (c.netTx ?? 0), 0) : null;
  const hostNet = containers.filter((c) => c.netShared).map((c) => c.name);
  const panel = (title: string, body: React.ReactNode, sub?: React.ReactNode, extra?: { actions?: React.ReactNode; live?: boolean }) => (
    <Panel title={title} live={extra?.live ?? true} stale={stale && (extra?.live ?? true)} staleTs={staleTs} actions={extra?.actions} bodyClassName="flex flex-col justify-between gap-2 pt-2">
      {loading ? <Skeleton className="h-9 w-24" /> : body}
      {sub && <div className="min-h-4 text-xs text-fg-3">{loading ? null : sub}</div>}
    </Panel>
  );
  return (
    <div className="grid grid-cols-2 gap-[var(--cc-gap)] md:grid-cols-4 lg:grid-cols-5">
      {panel(
        'Container',
        <div className="flex items-baseline gap-1.5">
          <Value size="2xl" parts={{ value: f.count(running.length), unit: '' }} />
          <span className="val text-lg text-fg-3">/ {f.count(containers.length)}</span>
        </div>,
        <StatusMatrix items={containers.map((c) => ({ name: c.name, tone: (({ ok: 'ok', info: 'ok', warn: 'warn', crit: 'crit', off: 'off' }) as const)[stateOf(c).tone] }))} />,
        { actions: <SourcePill q={q} /> },
      )}
      {panel(
        t('CPU of all containers'),
        hostShare !== null ? <Value size="2xl" parts={f.pctParts(hostShare)} raw={hostShare} fmt={(n) => f.pctParts(n)} minCh={5} /> : <NaValue size="2xl" label={t('no measurement')} reason={t('No CPU value is available for the containers yet.')} />,
        threads ? t('Share of {threads} threads · total {sum} of one thread', { threads: f.count(threads), sum: f.pct(sumCpu) }) : null,
      )}
      {panel(
        t('RAM of all containers'),
        anyMem ? <Value size="2xl" parts={f.ramParts(sumMem)} raw={sumMem} fmt={(n) => f.ramParts(n)} minCh={6} /> : <NaValue size="2xl" label={t('no measurement')} />,
        mem.data ? t('of {total} host RAM', { total: f.ram(mem.data.total) }) : null,
      )}
      {panel(
        t('Network'),
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="inline-flex items-baseline gap-1">
            <span className="text-sm" style={{ color: 'var(--cc-series-1)' }}>↓</span>
            <Value size="xl" parts={f.rateParts(rx)} minCh={4} />
          </span>
          <span className="inline-flex items-baseline gap-1">
            <span className="text-sm" style={{ color: 'var(--cc-series-2)' }}>↑</span>
            <Value size="xl" parts={f.rateParts(tx)} minCh={4} />
          </span>
        </div>,
        hostNet.length ? t('excluding host network: {names}', { names: hostNet.join(', ') }) : t('all containers have their own network'),
      )}
      <div className="hidden lg:block">
        {panel('docker.img', <NaValue size="2xl" label={t('not collected')} reason={t('Command Center does not read the docker.img usage.')} />, t('Usage is shown only in the Unraid WebGUI'), { live: false })}
      </div>
    </div>
  );
}

/** The command palette links to ?c=<name>&action=restart → open the confirmation dialog. */
function PaletteAction({ containers, action, name, clear }: { containers: Container[]; action: string | null; name: string | null; clear: () => void }) {
  const { run } = useActions();
  useEffect(() => {
    if (!action || !name || !containers.length) return;
    const c = containers.find((x) => x.name === name || x.id === name);
    if (c && !c.self && (action === 'restart' || action === 'stop') && c.state === 'running') run(c, action);
    clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action, name, containers.length]);
  return null;
}

