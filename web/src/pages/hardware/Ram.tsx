// RAM section: budget (commitments vs. usage) with consumer table, stacked RAM history.
import { useMemo } from 'react';
import { t, useLocale } from '@/i18n';
import { Lock, Info } from 'lucide-react';
import { Panel, Skeleton, Sparkline, TimeSeries, Legend, useHidden, ErrorState, Tip, type TsSeries } from '@/components/ui';
import { RamBudget } from '@/components/domain';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import { useIsStale } from '@/lib/live';
import * as f from '@/lib/format';
import type { MemBudget, MemData } from '@/shell/types';
import { useRawHistory, minMax, downsample, Stat, gapStep } from './shared';

const histKey = (i: MemBudget['items'][0]) => (i.kind === 'arc' ? 'mem.arc' : i.kind === 'container' && i.id !== 'ctr:other' ? `ctr.${i.label}.mem` : null);

export function RamBudgetPanel({ budget, mem, ts, className }: { budget: MemBudget | undefined; mem: MemData | undefined; ts: number | null; className?: string }) {
  const stale = useIsStale(ts, 2000);
  const keys = useMemo(() => (budget?.items.map(histKey).filter((k): k is string => !!k) ?? []), [budget?.items.map((i) => i.id).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const hist = useRawHistory(keys, '24h');
  return (
    <Panel
      title={t('RAM budget')}
      meta={budget ? t('{v} total', { v: f.ram(budget.total) }) : undefined}
      live
      stale={stale}
      staleTs={ts}
      className={className}
      bodyClassName="flex flex-col gap-4"
      footer={
        budget && (
          <span className="flex min-w-0 items-center gap-1.5">
            <Info className="size-3 flex-none" /> <span className="truncate">{budget.note}</span>
          </span>
        )
      }
    >
      {!budget ? (
        <Skeleton lines={6} />
      ) : (
        <>
          <RamBudget budget={budget} mem={mem} compact />
          <div className="overflow-x-auto">
            <table className="cc-table text-sm" style={{ tableLayout: 'fixed', minWidth: '30rem' }}>
              <thead>
                <tr>
                  <th scope="col">{t('Consumer')}</th>
                  <th scope="col" className="r" style={{ width: '5.5rem' }}>{t('now')}</th>
                  <th scope="col" className="r" style={{ width: '6rem' }}>{t('Maximum')}</th>
                  <th scope="col" className="r" style={{ width: '6.5rem' }}>{t('Peak 24 h')}</th>
                  <th scope="col" style={{ width: '22%' }}>24 h</th>
                </tr>
              </thead>
              <tbody>
                {budget.items.map((i) => {
                  const k = histKey(i);
                  const pts = k ? hist.data?.[k] : undefined;
                  const peak = k ? minMax(pts).max : null;
                  const col = i.kind === 'vm' ? 3 : i.kind === 'arc' ? 8 : i.kind === 'container' ? 4 : 10;
                  return (
                    <tr key={i.id}>
                      <td>
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="size-2 flex-none rounded-[2px]" style={{ background: `var(--cc-series-${col})` }} />
                          <span className="truncate text-fg-1">{i.label}</span>
                          {i.kind === 'vm' && (
                            <Tip content={t('fixed reservation')}>
                              <Lock className="size-3 flex-none text-fg-3" aria-label={t('fixed reservation')} />
                            </Tip>
                          )}
                        </span>
                      </td>
                      <td className="r num">{f.ram(i.used)}</td>
                      <td className="r num">{i.max ? f.ram(i.max) : <span className="text-fg-3">{t('no limit')}</span>}</td>
                      <td className="r num">{i.kind === 'vm' ? <span className="text-fg-3">{t('fixed')}</span> : k ? (hist.data ? f.ram(peak) : '…') : <span className="text-fg-4">–</span>}</td>
                      <td>{pts && pts.length > 1 ? <Sparkline data={downsample(pts)} color={col} height={1.5} live={false} max={i.max ?? undefined} ariaLabel={t('{name} last 24 h', { name: i.label })} /> : <span className="text-fg-4">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {hist.error && <p className="text-xs text-fg-3">{t('Per-consumer history could not be loaded: {error}', { error: hist.error })}</p>}
        </>
      )}
    </Panel>
  );
}

/** Stacked RAM history: used (without ARC) · ARC · cache/buffers · free. Thresholds from the memory budget. */
export function RamHistory({ mem, budget, range, className }: { mem: MemData | undefined; budget: MemBudget | undefined; range: Range; className?: string }) {
  const keys = useMemo(() => ['mem.used', 'mem.arc', 'mem.cache', 'mem.available'], []);
  const extract = useMemo(() => (d: MemData) => ({ 'mem.used': d.used, 'mem.arc': d.arc?.size ?? null, 'mem.cache': d.cache + d.buffers, 'mem.available': d.available }), []);
  const h = useHistory(keys, range, 'mem', extract);
  const { hidden, toggle } = useHidden();
  const locale = useLocale();
  const total = mem?.total ?? budget?.total;
  const series: TsSeries[] = useMemo(() => {
    const used = h.data['mem.used'] ?? [];
    const idx = (k: string) => new Map((h.data[k] ?? []).map((p) => [Math.round(p[0] / 1000), p[1]]));
    const near = (m: Map<number, number | null>, ts: number) => {
      const s = Math.round(ts / 1000);
      return m.get(s) ?? m.get(s - 1) ?? m.get(s + 1) ?? null;
    };
    const arc = idx('mem.arc');
    const cacheM = idx('mem.cache');
    const usedNoArc: [number, number | null][] = used.map(([ts, v]) => {
      const a = near(arc, ts);
      return [ts, v === null ? null : a === null ? v : Math.max(0, v - a)];
    });
    const cache = h.data['mem.cache'] ?? [];
    const free: [number, number | null][] = total
      ? used.map(([ts, v]) => {
          const c = near(cacheM, ts);
          return [ts, v === null || c === null ? null : Math.max(0, total - v - c)];
        })
      : [];
    return [
      { key: 'used', name: t('Used (VMs, containers, Unraid)'), data: usedNoArc, color: 3, stack: 'm', area: true, main: true, hidden: hidden.has('used') },
      { key: 'arc', name: t('ZFS ARC'), data: h.data['mem.arc'] ?? [], color: 8, stack: 'm', area: true, hidden: hidden.has('arc') },
      { key: 'cache', name: t('Cache/buffers'), data: cache, color: 6, stack: 'm', area: true, hidden: hidden.has('cache') },
      { key: 'free', name: t('Free'), data: free, color: 10, stack: 'm', area: true, dashed: true, hidden: hidden.has('free') },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [h.data, hidden, total, locale]);
  return (
    <Panel
      title={t('RAM history')}
      live={h.live}
      className={className}
      bodyClassName="flex flex-col gap-3"
      actions={<Legend items={[{ key: 'used', name: t('Used'), color: 3 }, { key: 'arc', name: 'ARC', color: 8 }, { key: 'cache', name: t('Cache/buffers'), color: 6 }, { key: 'free', name: t('Free'), color: 10 }]} hidden={hidden} onToggle={toggle} />}
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t('Used')}>
          <span className="val text-xl tracking-tight text-fg-1">{f.ram(mem ? mem.total - mem.available : null)}</span>
        </Stat>
        <Stat label={t('Free')}>
          <span className="val text-xl tracking-tight text-fg-1">{f.ram(mem?.free)}</span>
        </Stat>
        <Stat label="Cache">
          <span className="val text-xl tracking-tight text-fg-1">{f.ram(mem?.cache)}</span>
        </Stat>
        <Stat label={t('Buffers')}>
          <span className="val text-xl tracking-tight text-fg-1">{f.ram(mem?.buffers)}</span>
        </Stat>
      </div>
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !h.data['mem.used'] ? (
        <Skeleton className="min-h-40 flex-1" />
      ) : (
        <div className="min-h-40 flex-1">
          <TimeSeries
            series={series}
            windowMs={RANGE_MS[range]}
            live={h.live}
            intervalMs={2000}
            yMax={total}
            format={(v) => f.ram(v)}
            axisFormat={(v) => f.dec(v / 1024 ** 3, 0)}
            thresholds={total && budget ? [{ value: (total * budget.thresholds.warn) / 100, tone: 'warn' }, { value: (total * budget.thresholds.crit) / 100, tone: 'crit' }] : undefined}
            stepMs={gapStep(h.step, range)}
            zoomStrip={range !== '1h' && range !== '6h'}
            group="hardware"
            ariaLabel={t('RAM history, used {v}', { v: f.ram(mem ? mem.total - mem.available : null) })}
          />
        </div>
      )}
    </Panel>
  );
}
