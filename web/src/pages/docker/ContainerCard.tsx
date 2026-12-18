// Container card and compact row (DESIGN §6.11, §7.7 smartphone).
import type { ReactNode } from 'react';
import { Box, Play, RotateCw, Square, ScrollText, LoaderCircle } from 'lucide-react';
import { Bar, Dot, IconButton, Panel, Pill, Skeleton, Tip } from '@/components/ui';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import type { Container } from '@/shell/types';
import { useActions } from './actions';
import { actionBusy, netOf, portLabel, selfRestartTip, selfStopTip, stateOf, uptimeSec } from './model';

export function HostNetPill() {
  return (
    <Pill tone="na" tip={t('This container uses the host network. Its traffic cannot be separated from the host and is counted under “Host”.')}>
      {t('Network not separable (host network)')}
    </Pill>
  );
}

export function HealthPill({ c }: { c: Container }) {
  if (!c.health || c.state !== 'running') return null;
  if (c.health === 'healthy') return <Pill tone="ok">Health ok</Pill>;
  if (c.health === 'unhealthy') return <Pill tone="warn">Health: {t('unhealthy')}</Pill>;
  return <Pill tone="info">Health: {c.health === 'starting' ? t('starting') : c.health}</Pill>;
}

export function StatePill({ c }: { c: Container }) {
  const s = stateOf(c);
  const tip = s.tone === 'crit' ? `${t('Exit code {code}', { code: c.exitCode ?? '–' })}${c.oomKilled ? ` · ${t('killed by the kernel for running out of memory (OOM)')}` : ''} · ${f.relative(c.finishedAt)}` : c.status;
  return (
    <Pill tone={s.tone} icon={s.tone === 'off' ? false : undefined} tip={tip}>
      {s.label}
    </Pill>
  );
}

/** Actions as icon buttons; while an action runs its icon spins and all actions are locked. */
export function ContainerActions({ c, onLogs, size = 'md' }: { c: Container; onLogs?: () => void; size?: 'md' }) {
  const { busy, run } = useActions();
  const b = busy[c.id];
  const running = c.state === 'running' || c.state === 'restarting' || c.state === 'paused';
  const spin = <LoaderCircle className="animate-spin" />;
  void size;
  return (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      {onLogs && (
        <IconButton label="Logs" onClick={onLogs}>
          <ScrollText />
        </IconButton>
      )}
      {running ? (
        <>
          <DisabledTip tip={c.self ? selfRestartTip() : null}>
            <IconButton label={t('Restart')} tip={!c.self} disabled={!!b || c.self} onClick={() => run(c, 'restart')}>
              {b === 'restart' ? spin : <RotateCw />}
            </IconButton>
          </DisabledTip>
          <DisabledTip tip={c.self ? selfStopTip() : null}>
            <IconButton label={t('Stop')} tip={!c.self} tone="danger" disabled={!!b || c.self} onClick={() => run(c, 'stop')}>
              {b === 'stop' ? spin : <Square />}
            </IconButton>
          </DisabledTip>
        </>
      ) : (
        <IconButton label={t('Start')} disabled={!!b} onClick={() => run(c, 'start')}>
          {b === 'start' ? spin : <Play />}
        </IconButton>
      )}
    </div>
  );
}

/** Tooltip with the reason on disabled buttons (disabled buttons do not fire mouse events). */
function DisabledTip({ tip, children }: { tip: string | null; children: ReactNode }) {
  if (!tip) return <>{children}</>;
  return (
    <Tip content={tip}>
      <span className="inline-flex" tabIndex={0} aria-label={tip}>
        {children}
      </span>
    </Tip>
  );
}

function Metric({ label, children, tip }: { label: string; children: ReactNode; tip?: string }) {
  const v = <span className="num block truncate text-base text-fg-1">{children}</span>;
  return (
    <div className="min-w-0">
      <span className="label-micro block">{label}</span>
      {tip ? <Tip content={tip}>{v}</Tip> : v}
    </div>
  );
}

const dash = <span className="text-fg-4">–</span>;

export function ContainerCard({ c, hostMem, now, onOpen, onLogs }: { c: Container; hostMem: number | null; now: number; onOpen: () => void; onLogs: () => void }) {
  const s = stateOf(c);
  const { busy } = useActions();
  const b = busy[c.id];
  const running = c.state === 'running';
  const net = netOf(c);
  const up = uptimeSec(c, now);
  const limit = c.memLimit;
  const memMax = limit ?? hostMem;
  const ports = c.ports.filter((p) => p.pub);
  const skel = s.transient || b === 'restart' || b === 'start';
  return (
    <Panel headless onClick={onOpen} status={s.tone === 'crit' ? 'crit' : undefined} className="@container" bodyClassName="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <span className="flex size-8 flex-none items-center justify-center rounded-[var(--cc-radius-md)] border border-line-1 bg-surface-2 text-fg-3">
          <Box className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-medium text-fg-1" title={c.name}>
            {c.name}
          </div>
          <div className="num truncate text-2xs text-fg-3" title={`${c.image} · ${c.networkMode}`}>
            {c.image} · {c.networkMode}
          </div>
        </div>
        <div className="flex flex-none flex-col items-end gap-1">
          {b ? (
            <Pill tone="info" icon={<LoaderCircle className="animate-spin" aria-hidden />}>
              {actionBusy(b)}
            </Pill>
          ) : (
            <StatePill c={c} />
          )}
          <HealthPill c={c} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-3 gap-y-2 @xs:grid-cols-[auto_auto_minmax(0,1fr)_auto] @xs:gap-x-4">
        <Metric label="CPU" tip={t('100 % equals one thread')}>
          {!running ? dash : skel ? <Skeleton className="h-4 w-12" /> : f.pct(c.cpu)}
        </Metric>
        <Metric label="RAM">{!running ? dash : skel ? <Skeleton className="h-4 w-12" /> : f.ram(c.mem)}</Metric>
        <Metric label={t('Network')} tip={net !== null ? `↓ ${f.rate(c.netRx)} · ↑ ${f.rate(c.netTx)}` : undefined}>
          {c.netShared || !running ? dash : skel ? <Skeleton className="h-4 w-14" /> : f.rate(net)}
        </Metric>
        {s.tone === 'crit' ? (
          <Metric label="Exit" tip={c.finishedAt ? f.dateTime(c.finishedAt) : undefined}>
            <span className="text-crit-fg">{c.exitCode ?? '–'}</span> <span className="text-xs text-fg-3">{f.relative(c.finishedAt, now)}</span>
          </Metric>
        ) : (
          <Metric label="Uptime">{up !== null ? f.duration(up) : dash}</Metric>
        )}
      </div>

      {running && memMax !== null && (
        <Tip content={limit ? t('{used} of {limit} limit', { used: f.ram(c.mem), limit: f.ram(limit) }) : t('No limit set · share of host RAM ({total})', { total: f.ram(hostMem) })}>
          <div>
            <Bar value={c.mem} max={memMax ?? undefined} warn={limit ? 85 : undefined} crit={limit ? 95 : undefined} />
          </div>
        </Tip>
      )}

      <div className="flex min-w-0 items-center gap-2 text-xs text-fg-3">
        <span className="min-w-0 flex-1 truncate">
          {ports.length > 0 && <span className="num text-fg-2">{ports.slice(0, 2).map(portLabel).join(' ')}{ports.length > 2 ? ` +${ports.length - 2}` : ''} · </span>}
          {limit ? t('Limit {v}', { v: f.ram(limit) }) : t('no limit')} · {tn(c.restarts, '{n} restart', '{n} restarts', { n: f.count(c.restarts) })}
        </span>
        <ContainerActions c={c} onLogs={onLogs} />
      </div>

      {c.netShared && (
        <div>
          <HostNetPill />
        </div>
      )}
    </Panel>
  );
}

/** Smartphone: compact row (status dot, name, CPU, RAM); actions only in the sheet. */
export function ContainerRow({ c, onOpen }: { c: Container; onOpen: () => void }) {
  const s = stateOf(c);
  const running = c.state === 'running';
  return (
    <button type="button" onClick={onOpen} className="grid h-11 w-full grid-cols-[auto_minmax(0,1fr)_4rem_4.5rem] items-center gap-3 border-b border-line-1 px-3 text-left text-sm last:border-0 hover:bg-surface-2">
      <Dot tone={s.tone} label={s.label} />
      <span className="min-w-0">
        <span className="block truncate text-fg-1">{c.name}</span>
        {s.group !== 'running' && <span className="block truncate text-2xs text-fg-3">{s.label}</span>}
      </span>
      <span className="num text-right text-fg-2">{running ? f.pct(c.cpu) : <span className="text-fg-4">–</span>}</span>
      <span className="num text-right text-fg-2">{running ? f.ram(c.mem) : <span className="text-fg-4">–</span>}</span>
    </button>
  );
}
