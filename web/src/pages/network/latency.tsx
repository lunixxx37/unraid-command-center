// Latency and packet loss (DESIGN §7.4): three lines (gateway, DNS, internet), loss as bars underneath.
import { useMemo } from 'react';
import { useMedia } from '@/lib/hooks';
import { ErrorState, Legend, Panel, Skeleton, TimeSeries, useEChart, useHidden, type TsSeries } from '@/components/ui';
import { useChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import { useHistory } from '@/lib/series';
import * as f from '@/lib/format';
import type { PingState } from '@/shell/types';
import { t, useLocale } from '@/i18n';

const COLORS: Record<string, number> = { gw: 6, dns: 9, inet: 1 };

function LossStrip({ data, min, max }: { data: [number, number | null][]; min: number; max: number }) {
  const th = useChartTheme();
  const locale = useLocale();
  const option = useMemo(
    () => ({
      animation: !reducedMotion(),
      animationDurationUpdate: 0,
      grid: { left: 8, right: 12, top: 2, bottom: 2, containLabel: false },
      tooltip: { trigger: 'axis', transitionDuration: 0, backgroundColor: th.surface3, borderWidth: 0, padding: [6, 8], formatter: (ps: any[]) => `<div class="cc-ctip"><div class="cc-ctip-h">${f.time(ps[0].value[0])}</div><div class="cc-ctip-r"><i style="background:${th.crit}"></i><span>${t('Loss (max.)')}</span><b>${f.pct(ps[0].value[1], true)}</b></div></div>` },
      xAxis: { type: 'time', min, max, show: false },
      yAxis: { type: 'value', min: 0, max: 100, show: false },
      series: [{ type: 'bar', barMaxWidth: 3, barMinHeight: 0, itemStyle: { color: th.crit, borderRadius: 1 }, data: data.filter((d) => (d[1] ?? 0) > 0) }],
    }),
    [data, min, max, th, locale],
  );
  const { ref } = useEChart(option, [option]);
  return <div ref={ref} style={{ height: '1.75rem', width: '100%' }} role="img" aria-label={t('Packet loss per probe')} />;
}

export function LatencyPanel({ ping, stale, staleTs }: { ping: Record<string, PingState> | undefined; stale: boolean; staleTs: number | null }) {
  const ids = useMemo(() => Object.keys(ping ?? {}).sort((a, b) => (a === 'inet' ? 1 : b === 'inet' ? -1 : a.localeCompare(b))), [ping ? Object.keys(ping).join() : '']); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = useMemo(() => ids.flatMap((id) => [`ping.${id}.rtt`, `ping.${id}.loss`]), [ids]);
  const h = useHistory(keys, '1h', 'ping', (d: Record<string, PingState>) => Object.fromEntries(ids.flatMap((id) => [[`ping.${id}.rtt`, d[id]?.rtt], [`ping.${id}.loss`, d[id]?.loss]])));
  const { hidden, toggle, isolate } = useHidden();
  const narrow = useMedia('(max-width: 639px)');
  const series: TsSeries[] = ids.map((id) => ({ key: id, name: ping?.[id]?.label ?? id, data: h.data[`ping.${id}.rtt`] ?? [], color: COLORS[id] ?? 10, main: id === 'inet', area: false, hidden: hidden.has(id) }));
  const loss = useMemo(() => {
    const m = new Map<number, number>();
    for (const id of ids) for (const [ts, v] of h.data[`ping.${id}.loss`] ?? []) if (v !== null) m.set(ts, Math.max(m.get(ts) ?? 0, v));
    return [...m.entries()].sort((a, b) => a[0] - b[0]) as [number, number | null][];
  }, [h.data, ids]);
  const now = Date.now();
  const anyLoss = loss.some((l) => (l[1] ?? 0) > 0);
  return (
    <Panel
      title={t('Latency and loss')}
      live
      stale={stale}
      staleTs={staleTs}
      meta="1 h"
      actions={narrow ? undefined : <Legend items={ids.map((id) => ({ key: id, name: ping?.[id]?.label.replace(/\s*\(.*\)$/, '') ?? id, color: COLORS[id] ?? 10 }))} hidden={hidden} onToggle={toggle} onIsolate={(k) => isolate(k, ids)} />}
      className="h-full"
      bodyClassName="flex flex-col gap-2"
    >
      <div className="grid grid-cols-3 gap-2">
        {ids.map((id) => {
          const p = ping![id];
          return (
            <div key={id} className="min-w-0">
              <div className="label-micro truncate" title={`${p.label} · ${p.host}`}>
                {p.label.replace(/\s*\(.*\)$/, '')}
              </div>
              <div className="num truncate text-sm text-fg-1">
                {f.ms(p.rtt)} <span className="text-xs text-fg-3">· {t('{pct} loss', { pct: f.pct(p.loss, true) })}</span>
              </div>
              {p.error && <div className="truncate text-xs text-crit-fg" title={p.error}>{p.error}</div>}
            </div>
          );
        })}
      </div>
      {h.error ? (
        <ErrorState reason={h.error} />
      ) : !ids.length || (h.loading && !Object.keys(h.data).length) ? (
        <Skeleton className="min-h-[10rem] flex-1" />
      ) : (
        <>
          <div className="min-h-[10rem] flex-1">
            <TimeSeries series={series} live intervalMs={10000} windowMs={3600e3} stepMs={Math.max(h.step, 60000)} format={f.ms} ariaLabel={t('Latency, last hour: {values}', { values: ids.map((id) => `${ping![id].label} ${f.ms(ping![id].rtt)}`).join(', ') })} />
          </div>
          <div className="flex items-center gap-2">
            <span className="label-micro w-14 flex-none">{t('Loss')}</span>
            {anyLoss ? <LossStrip data={loss} min={now - 3600e3} max={now} /> : <span className="text-xs text-fg-3">{t('No packet loss in the last hour')}</span>}
          </div>
        </>
      )}
    </Panel>
  );
}
