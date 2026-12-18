// Forms for the server settings (GET/PUT /api/settings). Changes go into the shared draft.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus, Trash2, Download, ExternalLink, ArrowRight } from 'lucide-react';
import { Panel, Toggle, Chip, Button, IconButton, Pill, Skeleton, ErrorState, EmptyState, toast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import type { Container, Sensor } from '@/shell/types';
import { SettingRow, NumField, type AppSettings, type Patch } from './ui';
import { t, useLocale, intlLocale } from '@/i18n';

type P = { s: AppSettings; patch: Patch };

const perMin = (ms: number) => t('≈ {n} queries/min', { n: f.dec(60000 / ms, ms >= 60000 ? 1 : 0) });

export function Polling({ s, patch }: P) {
  const I = s.intervals;
  const rows: { k: keyof AppSettings['intervals']; name: string; hint: string; min: number; max: number }[] = [
    { k: 'fast', name: t('Live values'), hint: t('CPU, RAM, network, containers'), min: 1000, max: 10000 },
    { k: 'sensors', name: t('Sensors'), hint: t('Temperatures, iGPU, power'), min: 1000, max: 30000 },
    { k: 'conns', name: t('Connections'), hint: t('open connections and listening ports'), min: 2000, max: 60000 },
    { k: 'storage', name: t('Disks and SMART'), hint: t('Unraid disk status (emhttp)'), min: 10000, max: 300000 },
    { k: 'vms', name: t('VMs'), hint: t('libvirt status and load'), min: 3000, max: 120000 },
    { k: 'services', name: t('Service checks'), hint: t('TCP/HTTP check of all services'), min: 10000, max: 600000 },
    { k: 'ping', name: t('Ping'), hint: t('Gateway, DNS, internet'), min: 2000, max: 120000 },
  ];
  return (
    <Panel title={t('Polling intervals')} footer={<span>{t('Shorter intervals increase the load on the server. The load is shown next to each value as queries per minute.')}</span>}>
      {rows.map((r) => (
        <SettingRow key={r.k} name={r.name} hint={`${r.hint} · ${perMin(I[r.k])}`}>
          <NumField label={r.name} value={I[r.k]} min={r.min} max={r.max} scale={1000} unit="s" onChange={(v) => patch('intervals', { ...I, [r.k]: v })} />
        </SettingRow>
      ))}
    </Panel>
  );
}

export function Retention({ s, patch }: P) {
  const R = s.retention;
  const rows: { k: keyof AppSettings['retention']; name: string; hint: string; min: number; max: number; unit: string }[] = [
    { k: 'metrics1mDays', name: t('History, 1-minute resolution'), hint: t('Basis for 1 h to 7 d'), min: 1, max: 31, unit: t('d') },
    { k: 'metrics15mDays', name: t('History, 15-minute resolution'), hint: t('Basis for 30 d and longer'), min: 30, max: 1000, unit: t('d') },
    { k: 'logsDays', name: t('Logs'), hint: t('Log Center'), min: 1, max: 90, unit: t('d') },
    { k: 'logsMaxRows', name: t('Logs, maximum'), hint: t('oldest rows are deleted first'), min: 10000, max: 3000000, unit: t('rows') },
    { k: 'accessDays', name: t('Access records'), hint: t('Proxy, tunnel and direct access (Geo Map)'), min: 1, max: 365, unit: t('d') },
    { k: 'dnsDays', name: t('DNS statistics'), hint: t('Minute values and top lists'), min: 1, max: 365, unit: t('d') },
    { k: 'alertsDays', name: t('Alerts'), hint: t('History'), min: 7, max: 1000, unit: t('d') },
  ];
  return (
    <Panel title={t('Retention')} footer={<span>{t('The server does not report the storage used per area.')}</span>}>
      {rows.map((r) => (
        <SettingRow key={r.k} name={r.name} hint={r.hint}>
          <NumField label={r.name} value={R[r.k]} min={r.min} max={r.max} unit={r.unit} width={r.k === 'logsMaxRows' ? '7.5rem' : '6rem'} onChange={(v) => patch('retention', { ...R, [r.k]: v })} />
        </SettingRow>
      ))}
    </Panel>
  );
}

function ThresholdPreview({ warn, crit }: { warn: number; crit: number }) {
  const w = Math.min(warn, crit), c = Math.max(warn, crit);
  return (
    <div className="relative h-2 w-40 overflow-hidden rounded-full bg-bg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }} aria-hidden>
      <span className="absolute inset-y-0 left-0" style={{ width: `${w}%`, background: 'var(--cc-accent-bg-strong)' }} />
      <span className="absolute inset-y-0" style={{ left: `${w}%`, width: `${c - w}%`, background: 'var(--cc-warn)' }} />
      <span className="absolute inset-y-0" style={{ left: `${c}%`, right: 0, background: 'var(--cc-crit)' }} />
    </div>
  );
}

export function Thresholds({ s, patch }: P) {
  const T = s.thresholds;
  const rows: { name: string; hint: string; w: keyof AppSettings['thresholds']; c: keyof AppSettings['thresholds'] }[] = [
    { name: t('CPU load'), hint: t('Colouring of rings and bars'), w: 'cpuWarn', c: 'cpuCrit' },
    { name: t('RAM usage'), hint: t('RAM budget and status bar'), w: 'ramWarn', c: 'ramCrit' },
    { name: t('Disk space'), hint: t('Fill bars of disks and pools'), w: 'diskWarn', c: 'diskCrit' },
  ];
  return (
    <Panel title={t('Thresholds')} footer={<span>{t('Applies to the display. Alerts have their own thresholds under Alerts › Rules. Temperature limits per sensor type are fixed.')}</span>}>
      {rows.map((r) => (
        <SettingRow key={r.w} name={r.name} hint={r.hint} error={T[r.w] >= T[r.c] ? t('The critical threshold must be above the warning threshold.') : undefined}>
          <ThresholdPreview warn={T[r.w]} crit={T[r.c]} />
          <span className="text-xs text-warn-fg">{t('Warning')}</span>
          <NumField label={t('{name} warning', { name: r.name })} value={T[r.w]} min={1} max={100} unit="%" width="4.5rem" onChange={(v) => patch('thresholds', { ...T, [r.w]: v })} />
          <span className="text-xs text-crit-fg">{t('Critical')}</span>
          <NumField label={t('{name} critical', { name: r.name })} value={T[r.c]} min={1} max={100} unit="%" width="4.5rem" onChange={(v) => patch('thresholds', { ...T, [r.c]: v })} />
        </SettingRow>
      ))}
    </Panel>
  );
}

const HOST_RE = /^[a-zA-Z0-9.:-]{1,253}$/;
export function PingTargets({ s, patch }: P) {
  const list = s.pingTargets;
  const set = (i: number, p: Partial<AppSettings['pingTargets'][number]>) => patch('pingTargets', list.map((t, j) => (j === i ? { ...t, ...p } : t)));
  return (
    <Panel
      title={t('Ping targets')}
      meta={t('{n} of {total}', { n: list.length, total: 10 })}
      actions={<Button size="sm" icon={<Plus />} disabled={list.length >= 10} onClick={() => patch('pingTargets', [...list, { id: `p${Date.now().toString(36)}`, label: '', host: '' }])}>{t('Target')}</Button>}
      footer={<span>{t('Targets without a valid host are discarded on save. History per target under Network.')}</span>}
    >
      {list.length === 0 ? (
        <EmptyState title={t('No ping targets')} />
      ) : (
        list.map((x, i) => (
          <div key={x.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2 border-b border-line-1 py-2.5 last:border-0">
            <input className="cc-input" aria-label={t('Label')} placeholder={t('Label')} value={x.label} onChange={(e) => set(i, { label: e.target.value })} />
            <span className="flex flex-col gap-0.5">
              <input className="cc-input num" aria-label={t('Host')} placeholder={t('Host or IP')} value={x.host} onChange={(e) => set(i, { host: e.target.value.trim() })} style={{ borderColor: x.host && !HOST_RE.test(x.host) ? 'var(--cc-crit-line)' : undefined }} />
              {!HOST_RE.test(x.host) && <span className="text-2xs text-crit-fg">{x.host ? t('invalid host') : t('host missing')}</span>}
            </span>
            <IconButton label={t('Remove')} onClick={() => patch('pingTargets', list.filter((_, j) => j !== i))}>
              <Trash2 />
            </IconButton>
          </div>
        ))
      )}
    </Panel>
  );
}

export function SensorNames({ s, patch }: P) {
  const { data } = useTopic<{ sensors: Sensor[] }>('sensors');
  const names = s.sensorNames;
  const set = (id: string, v: string) => {
    const n = { ...names };
    if (v.trim()) n[id] = v;
    else delete n[id];
    patch('sensorNames', n);
  };
  return (
    <Panel title={t('Sensor names')} footer={<span>{t('The mainboard does not provide sensor names. The numbers follow the driver order. Empty field = original name.')}</span>}>
      {!data ? (
        <Skeleton lines={8} />
      ) : data.sensors.length === 0 ? (
        <EmptyState title={t('No sensors reported')} />
      ) : (
        data.sensors.map((x) => (
          <SettingRow key={x.id} name={<span className="num text-sm">{x.chip} · {x.label}</span>} hint={<span className="num">{x.id} · {t('current {value}', { value: f.temp(x.value) })}</span>}>
            <input className="cc-input w-56" aria-label={t('Name for {label}', { label: x.label })} placeholder={x.label} maxLength={40} value={names[x.id] ?? ''} onChange={(e) => set(x.id, e.target.value)} />
          </SettingRow>
        ))
      )}
    </Panel>
  );
}

function ContainerChips({ selected, onChange }: { selected: string[]; onChange: (v: string[]) => void }) {
  const { data } = useTopic<{ containers: Container[] }>('docker');
  const locale = useLocale();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const names = useMemo(() => [...new Set([...(data?.containers ?? []).map((c) => c.name), ...selected])].sort((a, b) => a.localeCompare(b, intlLocale())), [data, selected, locale]);
  if (!data) return <Skeleton lines={2} />;
  return (
    <div className="flex flex-wrap gap-1.5 py-2">
      {names.map((n) => {
        const on = selected.includes(n);
        const known = data.containers.some((c) => c.name === n);
        return (
          <Chip key={n} active={on} onClick={() => onChange(on ? selected.filter((x) => x !== n) : [...selected, n])} title={known ? undefined : t('Container no longer exists')}>
            {n}
            {!known && t(' (missing)')}
          </Chip>
        );
      })}
    </div>
  );
}

export function VpnContainers({ s, patch }: P) {
  return (
    <Panel title={t('VPN containers')} meta={t('{n} selected', { n: s.vpnContainers.length })} footer={<span>{t('Targets of these containers appear on the Geo Map as “VPN endpoint” instead of a normal outgoing connection.')}</span>}>
      <ContainerChips selected={s.vpnContainers} onChange={(v) => patch('vpnContainers', v)} />
    </Panel>
  );
}

export function ContainerLogs({ s, patch }: P) {
  const L = s.logs;
  return (
    <Panel title={t('Container logs')}>
      <SettingRow name={t('Collect container logs')} hint={t('stdout/stderr of all containers via the Docker API')}>
        <Toggle checked={L.containerLogs} onChange={(v) => patch('logs', { ...L, containerLogs: v })} />
      </SettingRow>
      <SettingRow name={t('Rate limit')} hint={t('Lines per second and container; anything above is discarded and counted')}>
        <NumField label={t('Rate limit')} value={L.containerMaxLinesPerSec} min={1} max={500} unit="/s" onChange={(v) => patch('logs', { ...L, containerMaxLinesPerSec: v })} />
      </SettingRow>
      <div className="pt-3">
        <div className="text-base text-fg-1">{t('Excluded containers')}</div>
        <div className="text-xs text-fg-3">{t('Logs of the selected containers are not collected.')}</div>
        <ContainerChips selected={L.excludeContainers} onChange={(v) => patch('logs', { ...L, excludeContainers: v })} />
      </div>
    </Panel>
  );
}

const URL_RE = /^https?:\/\/[^\s]{1,300}$/;
export function ServiceChecks({ s, patch }: P) {
  const C = s.serviceChecks;
  const set = (i: number, p: Partial<AppSettings['serviceChecks']['extra'][number]>) => patch('serviceChecks', { ...C, extra: C.extra.map((e, j) => (j === i ? { ...e, ...p } : e)) });
  return (
    <Panel title={t('Service checks')} footer={<span>{t('Custom checks appear under Services in the “Custom” group. HTTP responses below 500 count as reachable.')}</span>}>
      <SettingRow name={t('Detect automatically')} hint={t('Containers with published ports, Unraid services and proxy targets')}>
        <Toggle checked={C.autoDiscover} onChange={(v) => patch('serviceChecks', { ...C, autoDiscover: v })} />
      </SettingRow>
      <div className="flex items-center justify-between pt-3">
        <div>
          <div className="text-base text-fg-1">{t('Custom URLs')}</div>
          <div className="text-xs text-fg-3">{t('{n} of {total}', { n: C.extra.length, total: 50 })}</div>
        </div>
        <Button size="sm" icon={<Plus />} disabled={C.extra.length >= 50} onClick={() => patch('serviceChecks', { ...C, extra: [...C.extra, { id: `x${Date.now().toString(36)}`, name: '', url: '' }] })}>URL</Button>
      </div>
      {C.extra.map((e, i) => (
        <div key={e.id} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-start gap-2 border-b border-line-1 py-2.5 last:border-0">
          <input className="cc-input" aria-label={t('Name')} placeholder={t('Name')} value={e.name} onChange={(x) => set(i, { name: x.target.value })} />
          <span className="flex flex-col gap-0.5">
            <input className="cc-input num" aria-label={t('URL')} placeholder="https://…" value={e.url} onChange={(x) => set(i, { url: x.target.value.trim() })} style={{ borderColor: e.url && !URL_RE.test(e.url) ? 'var(--cc-crit-line)' : undefined }} />
            {!URL_RE.test(e.url) && <span className="text-2xs text-crit-fg">{e.url ? t('URL must start with http:// or https://') : t('URL missing')}</span>}
          </span>
          <IconButton label={t('Remove')} onClick={() => patch('serviceChecks', { ...C, extra: C.extra.filter((_, j) => j !== i) })}>
            <Trash2 />
          </IconButton>
        </div>
      ))}
    </Panel>
  );
}

interface GeoInfo { loaded: boolean; version: string | null; buildEpoch: number | null; type: string | null; downloading: boolean; error: string | null; attribution: { text: string; url: string; license: string }; autoUpdate: boolean }
export function GeoIp({ s, patch }: P) {
  const { data, error, reload } = useApi<GeoInfo>('/geo/db');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      const r = await api.post<{ ok: boolean; version?: string; error?: string }>('/geo/db/update');
      toast(r.ok ? { tone: 'ok', title: t('Geo database loaded'), detail: r.version } : { tone: 'crit', title: t('Download failed'), detail: r.error });
    } catch (e) {
      toast({ tone: 'crit', title: t('Download failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
      reload();
    }
  };
  return (
    <Panel
      title={t('Geo IP')}
      actions={data ? data.downloading ? <Pill tone="info">{t('downloading')}</Pill> : data.loaded ? <Pill tone="ok">{t('loaded')}</Pill> : <Pill tone="na">{t('No geo database')}</Pill> : null}
      footer={
        data ? (
          <a className="inline-flex items-center gap-1 text-accent-fg hover:underline" href={data.attribution.url} target="_blank" rel="noreferrer">
            {data.attribution.text} · {data.attribution.license} <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : undefined
      }
    >
      {error && !data ? (
        <ErrorState reason={t('The geo database status could not be loaded.')} detail={error.message} onRetry={reload} />
      ) : !data ? (
        <Skeleton lines={4} />
      ) : (
        <>
          <SettingRow name={t('Database version')} hint={data.type ?? undefined} error={data.error ?? undefined}>
            <span className="num text-sm text-fg-1">{data.version ?? '–'}</span>
            {data.buildEpoch && <span className="num text-xs text-fg-3">{t('built {date}', { date: f.date(data.buildEpoch) })}</span>}
          </SettingRow>
          {!data.loaded && <p className="py-2 text-sm text-fg-2">{t('Without a database, addresses cannot be assigned to a location. Counters and table keep working.')}</p>}
          <SettingRow name={t('Update automatically')} hint={s.geo.autoUpdate && !data.autoUpdate ? t('Disabled in the container configuration; this setting has no effect then.') : t('download new DB-IP releases automatically')}>
            <Toggle checked={s.geo.autoUpdate} onChange={(v) => patch('geo', { autoUpdate: v })} />
          </SettingRow>
          <SettingRow name={data.loaded ? t('Update now') : t('Download database')} hint={t('downloads DB-IP City Lite from the server')}>
            <Button size="sm" icon={<Download />} disabled={busy || data.downloading} onClick={load}>
              {busy || data.downloading ? t('Downloading …') : data.loaded ? t('Update now') : t('Download database')}
            </Button>
          </SettingRow>
          <SettingRow name={t('Server location')} hint={t('Centre of the Geo Map')}>
            <Pill tone="na" tip={t('The backend does not offer the server location as a setting.')}>{t('not configurable')}</Pill>
          </SettingRow>
        </>
      )}
    </Panel>
  );
}

export function NotifyLink() {
  const nav = useNavigate();
  return (
    <Panel title={t('Notifications')}>
      <SettingRow name={t('Channels')} hint={t('ntfy, Discord, Telegram and email are set up and tested under Alerts.')}>
        <Button size="sm" icon={<ArrowRight />} onClick={() => nav('/alerts?tab=channels')}>{t('Alerts › Channels')}</Button>
      </SettingRow>
      <SettingRow name={t('Rules')} hint={t('Thresholds, duration and level per alert rule')}>
        <Button size="sm" variant="tertiary" icon={<ArrowRight />} onClick={() => nav('/alerts?tab=rules')}>{t('Alerts › Rules')}</Button>
      </SettingRow>
    </Panel>
  );
}
