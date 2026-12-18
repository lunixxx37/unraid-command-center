// Details drawer (DESIGN §6.16, §7.7): overview, logs, history. Selection lives in the URL (?c=…&tab=…).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownToLine, ExternalLink, Lock, RefreshCw, Download } from 'lucide-react';
import { Copyable, Drawer, EmptyState, ErrorState, IconButton, Inset, Legend, Pill, SearchInput, Segmented, Skeleton, Tabs, Tip, Toggle, TimeSeries, useHidden, Button } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { useTopic } from '@/lib/live';
import { useHistory, RANGE_MS, RANGE_OPTIONS, type Range } from '@/lib/series';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container, CpuData } from '@/shell/types';
import { ContainerActions, HealthPill, HostNetPill, StatePill } from './ContainerCard';
import { useActions } from './actions';
import { loadDetail, parseCpuset, portLabel, type ContainerDetail } from './model';

export type DrawerTab = 'overview' | 'logs' | 'stats';
const tabs = (): { value: DrawerTab; label: string }[] => [
  { value: 'overview', label: t('Overview') },
  { value: 'logs', label: 'Logs' },
  { value: 'stats', label: t('History') },
];

export function ContainerDrawer({ c, tab, onTab, onClose }: { c: Container; tab: DrawerTab; onTab: (t: DrawerTab) => void; onClose: () => void }) {
  const { dialogOpen } = useActions();
  return (
    <Drawer
      open
      onClose={() => !dialogOpen && onClose()}
      title={c.name}
      status={<StatePill c={c} />}
      actions={
        <>
          {c.webui && (
            <Tip content={`${t('Open WebUI')} · ${c.webui}`}>
              <a className="cc-iconbtn" href={c.webui} target="_blank" rel="noreferrer noopener" aria-label={t('Open WebUI')}>
                <ExternalLink />
              </a>
            </Tip>
          )}
          <ContainerActions c={c} />
        </>
      }
      tabs={<Tabs value={tab} tabs={tabs()} onChange={onTab} />}
    >
      {tab === 'overview' && <Overview c={c} />}
      {tab === 'logs' && <Logs c={c} />}
      {tab === 'stats' && <Stats c={c} />}
    </Drawer>
  );
}

// ---------- Overview ----------
function Section({ title, children, meta }: { title: string; children: ReactNode; meta?: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="label-micro mb-2 flex items-center gap-2">
        {title}
        {meta && <span className="normal-case tracking-normal text-fg-3">{meta}</span>}
      </h3>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-fg-3">{k}</dt>
          <dd className="min-w-0 break-words text-fg-1">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const dash = <span className="text-fg-4">–</span>;

function Overview({ c }: { c: Container }) {
  const [d, setD] = useState<ContainerDetail | null | undefined>(undefined);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    setD(undefined);
    loadDetail(c.name, reload ? 0 : 60e3).then((x) => live && setD(x));
    return () => {
      live = false;
    };
  }, [c.name, reload]);
  const services = useTopic<{ proxyHosts?: { domains: string[]; container: string | null; scheme: string; ok: boolean | null }[] }>('services');
  const proxies = (services.data?.proxyHosts ?? []).filter((h) => h.container === c.name);
  const running = c.state === 'running';
  const [tag, imgName] = useMemo(() => {
    const i = c.image.lastIndexOf(':');
    return i > c.image.lastIndexOf('/') ? [c.image.slice(i + 1), c.image.slice(0, i)] : ['latest', c.image];
  }, [c.image]);

  return (
    <>
      <Section title={t('State')}>
        <Facts
          rows={[
            [t('Status'), <span className="flex flex-wrap items-center gap-2"><span className="num text-fg-2">{c.status}</span><HealthPill c={c} /></span>],
            running && c.startedAt ? [t('Running for'), <span className="num">{f.duration((Date.now() - c.startedAt) / 1000)} <span className="text-fg-3">· {f.dateTime(c.startedAt)}</span></span>] : [t('Exited'), <span className="num">{c.finishedAt ? f.dateTime(c.finishedAt) : '–'} <span className="text-fg-3">· {t('Exit code {code}', { code: c.exitCode ?? '–' })}{c.oomKilled ? ' · OOM' : ''}</span></span>],
            [t('Restarts'), <span className="num">{f.count(c.restarts)}</span>],
            [t('Restart policy'), d === undefined ? <Skeleton className="h-4 w-20" /> : <span className="num">{d?.restartPolicy || '–'}</span>],
            ['CPU', running ? <span className="num">{f.pct(c.cpu)} <span className="text-fg-3">· {t('100 % = one thread')}</span></span> : dash],
            ['RAM', running ? <span className="num">{f.ram(c.mem)}{c.memLimit ? <span className="text-fg-3"> {t('of {limit} limit', { limit: f.ram(c.memLimit) })}</span> : <span className="text-fg-3"> · {t('no limit')}</span>}</span> : dash],
            [t('Processes'), running ? <span className="num">{f.count(c.pids)}</span> : dash],
            [t('Disk I/O'), running ? <span className="num">R {f.io(c.blkRead)} · W {f.io(c.blkWrite)}</span> : dash],
          ]}
        />
      </Section>

      <Section title="Image">
        <Facts
          rows={[
            ['Image', <Copyable value={imgName} />],
            ['Tag', <span className="num">{tag}</span>],
            [t('Created'), <span className="num">{f.dateTime(c.created)}</span>],
            ...(c.compose ? [[t('Compose project'), <span className="num">{c.compose}</span>] as [ReactNode, ReactNode]] : []),
          ]}
        />
      </Section>

      <Section title={t('Network')}>
        {c.netShared && (
          <div className="mb-2">
            <HostNetPill />
          </div>
        )}
        <Facts
          rows={[
            [t('Mode'), <span className="num">{c.networkMode}</span>],
            ...c.networks.map((n) => [<span className="num">{n.name}</span>, n.ip ? <span className="flex flex-wrap gap-x-3"><Copyable value={n.ip} />{n.mac && <span className="num text-fg-3">{n.mac}</span>}</span> : dash] as [ReactNode, ReactNode]),
            ['Ports', c.ports.length ? <span className="flex flex-wrap gap-x-3 gap-y-0.5">{c.ports.map((p) => <PortLink key={`${p.priv}${p.pub}${p.type}`} p={p} c={c} />)}</span> : dash],
            ...(running && !c.netShared ? [[t('Rate'), <span className="num"><span style={{ color: 'var(--cc-series-1)' }}>↓</span> {f.rate(c.netRx)} · <span style={{ color: 'var(--cc-series-2)' }}>↑</span> {f.rate(c.netTx)}</span>] as [ReactNode, ReactNode]] : []),
            ['Proxy hosts', proxies.length ? <span className="flex flex-col">{[...new Set(proxies.flatMap((p) => p.domains))].map((dm) => <span key={dm} className="num">{dm}</span>)}</span> : services.data ? <span className="text-fg-3">{t('none')}</span> : <Skeleton className="h-4 w-24" />],
          ]}
        />
      </Section>

      <Section title={t('CPU pinning')} meta={c.cpuset ? <span className="num">{c.cpuset}</span> : t('none – all threads')}>
        <ThreadBar cpuset={c.cpuset} />
      </Section>

      {d === undefined ? (
        <Skeleton lines={6} />
      ) : d === null ? (
        <ErrorState title={t('Details unavailable')} reason={t('Mounts and variables could not be loaded.')} onRetry={() => setReload((r) => r + 1)} />
      ) : (
        <>
          <Section title="Mounts" meta={f.count(d.mounts.length)}>
            {d.mounts.length ? (
              <ul className="flex flex-col divide-y divide-line-1 rounded-[var(--cc-radius-md)] border border-line-1">
                {d.mounts.map((m) => (
                  <li key={m.dst} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-1.5 text-xs">
                    <span className="min-w-0">
                      <span className="num block truncate text-fg-1" title={m.dst}>{m.dst}</span>
                      <span className="num block truncate text-fg-3" title={m.src}>{m.src}</span>
                    </span>
                    <Pill tone={m.rw ? 'off' : 'info'} icon={m.rw ? false : <Lock aria-hidden />}>{m.rw ? 'rw' : t('read-only')}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-sm text-fg-3">{t('none')}</span>
            )}
          </Section>
          <Section title={t('Variables')} meta={t('names only, values are not shown')}>
            {d.env.length ? (
              <div className="flex flex-wrap gap-1">
                {d.env.map((e) => (
                  <span key={e} className="num rounded-[var(--cc-radius-xs)] border border-line-1 bg-bg-2 px-1.5 text-2xs text-fg-2">
                    {e}
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-sm text-fg-3">{t('none')}</span>
            )}
          </Section>
          {(d.privileged || d.capAdd.length > 0 || d.devices.length > 0) && (
            <Section title={t('Privileges')}>
              <Facts
                rows={[
                  [t('Privileged'), d.privileged ? <Pill tone="warn">{t('yes')}</Pill> : t('no')],
                  ...(d.capAdd.length ? [['Capabilities', <span className="num text-xs">{d.capAdd.join(', ')}</span>] as [ReactNode, ReactNode]] : []),
                  ...(d.devices.length ? [[t('Devices'), <span className="num text-xs">{d.devices.join(', ')}</span>] as [ReactNode, ReactNode]] : []),
                ]}
              />
            </Section>
          )}
        </>
      )}
    </>
  );
}

function PortLink({ p, c }: { p: Container['ports'][number]; c: Container }) {
  const label = <span className="num">{portLabel(p)}{p.type !== 'tcp' ? `/${p.type}` : ''}</span>;
  // Link only when the WebUI points exactly at this port (no guessed URLs)
  if (c.webui && p.pub && new RegExp(`:${p.pub}(/|$)`).test(c.webui))
    return (
      <a className="cc-link inline-flex items-center gap-1" href={c.webui} target="_blank" rel="noreferrer noopener">
        {label}
        <ExternalLink className="size-3" />
      </a>
    );
  return label;
}

/** CPU pinning as a thread strip (P/E cores from the cpu topic). */
function ThreadBar({ cpuset }: { cpuset: string | null }) {
  const cpu = useTopic<CpuData>('cpu');
  const pins = parseCpuset(cpuset);
  const threads = cpu.data?.perThread;
  if (!threads) return <Skeleton className="h-6 w-full" />;
  return (
    <div className="flex flex-wrap gap-[3px]" role="list" aria-label={t('CPU pinning')}>
      {threads.map((th) => {
        const on = pins.size === 0 || pins.has(th.id);
        return (
          <Tip key={th.id} content={`${t('Thread {id} · {type}-core {core}', { id: th.id, type: th.type, core: th.core })}${pins.size ? ` · ${on ? t('pinned') : t('not assigned')}` : ''} · ${t('owned by {owner}', { owner: th.owner })}`}>
            <span
              role="listitem"
              className="num flex h-6 w-7 items-center justify-center rounded-[3px] text-2xs"
              style={{ background: on && pins.size ? 'var(--cc-accent-bg-strong)' : 'var(--cc-bg-2)', color: on ? 'var(--cc-text-1)' : 'var(--cc-text-4)', boxShadow: `inset 0 0 0 1px ${on && pins.size ? 'var(--cc-line-accent)' : 'var(--cc-line-1)'}` }}
            >
              {th.id}
            </span>
          </Tip>
        );
      })}
    </div>
  );
}

// ---------- Logs ----------
interface Line { ts: number | null; stream: string; line: string }
const TAILS = [300, 1000, 2000, 5000];

function Logs({ c }: { c: Container }) {
  const [tailIdx, setTailIdx] = useState(0);
  const [follow, setFollow] = useState(true);
  const [wrap, setWrap] = useState(false);
  const [q, setQ] = useState('');
  const tail = TAILS[tailIdx];
  const { data, error, initial, reload, loading } = useApi<{ lines: Line[] }>(`/docker/containers/${c.id}/logs?tail=${tail}`, { refreshMs: follow ? 5000 : undefined });
  const lines = useMemo(() => {
    const all = data?.lines ?? [];
    if (!q) return all;
    const s = q.toLowerCase();
    return all.filter((l) => l.line.toLowerCase().includes(s));
  }, [data, q]);
  const scroll = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: lines.length, getScrollElement: () => scroll.current, estimateSize: () => 20, overscan: 10 });
  // Follow: jump to the end when new lines arrive
  useEffect(() => {
    if (follow && lines.length) v.scrollToIndex(lines.length - 1, { align: 'end' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length, follow, data]);
  const download = () => {
    const text = (data?.lines ?? []).map((l) => `${l.ts ? new Date(l.ts).toISOString() : ''} ${l.stream} ${l.line}`).join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.name}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SearchInput value={q} onChange={setQ} placeholder={t('Search lines …')} className="min-w-[12rem] flex-1" />
        <Toggle checked={follow} onChange={setFollow} label={t('Follow')} />
        <Toggle checked={wrap} onChange={setWrap} label={t('Wrap')} />
        <div className="ml-auto flex items-center gap-1">
          <IconButton label={t('Reload')} onClick={reload}>
            <RefreshCw className={loading ? 'animate-spin' : undefined} />
          </IconButton>
          <IconButton label={t('Download as file')} onClick={download} disabled={!data?.lines.length}>
            <Download />
          </IconButton>
        </div>
      </div>
      <div className="flex items-center gap-2 text-xs text-fg-3">
        <span className="num">
          {q ? t('{n} of {total} lines', { n: f.count(lines.length), total: f.count(data?.lines.length ?? 0) }) : t('last {n} lines', { n: f.count(data?.lines.length ?? 0) })}
        </span>
        {follow && <span>· {t('refreshes every 5 s')}</span>}
        {tailIdx < TAILS.length - 1 && data && data.lines.length >= tail && (
          <Button size="sm" variant="tertiary" className="ml-auto" onClick={() => setTailIdx((i) => i + 1)}>
            {t('Load older ({n})', { n: f.count(TAILS[tailIdx + 1]) })}
          </Button>
        )}
      </div>
      {error ? (
        <ErrorState title={t('Logs unavailable')} reason={t('The socket proxy did not answer the log request.')} detail={error.message} onRetry={reload} />
      ) : initial ? (
        <Skeleton lines={10} />
      ) : lines.length === 0 ? (
        <EmptyState title={q ? t('No entries match this filter') : t('No log lines')} condition={q ? t('Search “{q}”', { q }) : t('The container has not written any output yet.')} onReset={q ? () => setQ('') : undefined} />
      ) : (
        <div ref={scroll} className="min-h-[16rem] flex-1 overflow-auto rounded-[var(--cc-radius-md)] border border-line-1 bg-bg-2 font-mono text-xs" onWheel={() => follow && setFollow(false)}>
          <div style={{ height: v.getTotalSize(), position: 'relative', minWidth: wrap ? undefined : 'max-content' }}>
            {v.getVirtualItems().map((vi) => {
              const l = lines[vi.index];
              return (
                <div
                  key={vi.key}
                  data-index={vi.index}
                  ref={v.measureElement}
                  className={`absolute left-0 grid w-full grid-cols-[4.75rem_minmax(0,1fr)] gap-2 px-2.5 leading-5 ${wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}
                  style={{ transform: `translateY(${vi.start}px)` }}
                >
                  <span className="text-fg-3">{l.ts ? f.time(l.ts) : ''}</span>
                  <span className={l.stream === 'stderr' ? 'text-fg-1' : 'text-fg-2'}>{q ? highlight(l.line, q) : l.line}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {!follow && lines.length > 0 && (
        <Button size="sm" className="self-end" icon={<ArrowDownToLine />} onClick={() => setFollow(true)}>
          {t('Jump to end and follow')}
        </Button>
      )}
    </div>
  );
}

function highlight(text: string, q: string): ReactNode {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded-[2px] bg-accent-bg text-accent-fg">{text.slice(i, i + q.length)}</mark>
      {highlight(text.slice(i + q.length), q)}
    </>
  );
}

// ---------- History ----------
function Stats({ c }: { c: Container }) {
  const [range, setRange] = useState<Range>('1h');
  const k = (s: string) => `ctr.${c.name}.${s}`;
  const keys = c.netShared ? [k('cpu'), k('mem')] : [k('cpu'), k('mem'), k('rx'), k('tx')];
  const h = useHistory(keys, range, 'docker', (d: { containers: Container[] }) => {
    const x = d.containers.find((y) => y.name === c.name);
    return { [k('cpu')]: x?.cpu, [k('mem')]: x?.mem, [k('rx')]: x?.netRx, [k('tx')]: x?.netTx };
  });
  const net = useHidden();
  const common = { windowMs: RANGE_MS[range], live: h.live, intervalMs: 2000, stepMs: h.step, zoomStrip: false, group: `ctr-${c.name}` };
  const empty = !h.loading && keys.every((x) => !(h.data[x] ?? []).some((p) => p[1] !== null));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-fg-3">{h.since ? t('Data since {date}', { date: f.date(h.since) }) : ''}</span>
        <Segmented value={range} options={RANGE_OPTIONS} onChange={setRange} label={t('Time range')} />
      </div>
      {h.error ? (
        <ErrorState title={t('History unavailable')} detail={h.error} />
      ) : empty ? (
        <EmptyState title={t('No history data')} condition={c.state === 'running' ? t('No measurements for this time range yet.') : t('The container was not running during this time range.')} />
      ) : (
        <>
          <Chart title="CPU" note={t('100 % = one thread')}>
            {h.loading ? <Skeleton className="h-full w-full" /> : <TimeSeries {...common} series={[{ key: 'cpu', name: 'CPU', data: h.data[k('cpu')] ?? [], color: 4, main: true }]} format={(v) => f.pct(v)} ariaLabel={t('CPU history {name}', { name: c.name })} />}
          </Chart>
          <Chart title="RAM" note={c.memLimit ? t('Limit {v}', { v: f.ram(c.memLimit) }) : t('no limit')}>
            {h.loading ? <Skeleton className="h-full w-full" /> : <TimeSeries {...common} series={[{ key: 'mem', name: 'RAM', data: h.data[k('mem')] ?? [], color: 4, main: true }]} format={(v) => f.ram(v)} ariaLabel={t('RAM history {name}', { name: c.name })} />}
          </Chart>
          {c.netShared ? (
            <Inset className="p-3">
              <HostNetPill />
            </Inset>
          ) : (
            <Chart title={t('Network')} legend={<Legend items={[{ key: 'rx', name: t('Receive'), color: 1 }, { key: 'tx', name: t('Send'), color: 2 }]} hidden={net.hidden} onToggle={net.toggle} onIsolate={(x) => net.isolate(x, ['rx', 'tx'])} />}>
              {h.loading ? (
                <Skeleton className="h-full w-full" />
              ) : (
                <TimeSeries
                  {...common}
                  mirrored
                  series={[
                    { key: 'rx', name: t('Receive'), data: h.data[k('rx')] ?? [], color: 1, main: true, hidden: net.hidden.has('rx') },
                    { key: 'tx', name: t('Send'), data: h.data[k('tx')] ?? [], color: 2, negative: true, area: true, hidden: net.hidden.has('tx') },
                  ]}
                  format={(v) => f.rate(v)}
                  ariaLabel={t('Network history {name}', { name: c.name })}
                />
              )}
            </Chart>
          )}
        </>
      )}
    </div>
  );
}

function Chart({ title, note, legend, children }: { title: string; note?: string; legend?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-2">
        <span className="label-micro">{title}</span>
        {note && <span className="text-2xs text-fg-3">{note}</span>}
        <span className="ml-auto">{legend}</span>
      </div>
      <div className="h-36">{children}</div>
    </div>
  );
}

