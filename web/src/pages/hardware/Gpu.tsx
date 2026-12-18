// GPU section: integrated GPU (live), discrete GPU passed through to a VM (hatched, no host telemetry), SR-IOV.
import { Link } from 'react-router';
import { t } from '@/i18n';
import { ArrowRight, Info } from 'lucide-react';
import { Panel, Ring, Value, NaValue, Pill, Unavailable, Skeleton, SourceState, Tip, Bar } from '@/components/ui';
import { useIsStale } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { GpuData, Vm } from '@/shell/types';
import { Stat } from './shared';
import { isGpu } from '../vms/model';

const ENGINE_ORDER = ['Render/3D', 'Video', 'VideoEnhance', 'Blitter', 'Compute'];
const ENGINE_LABEL: Record<string, string> = { 'Render/3D': 'Render', Video: 'Video', VideoEnhance: 'VideoEnhance', Blitter: 'Blitter', Compute: 'Compute' };
const THROTTLE: Record<string, string> = { pl1: 'PL1 (sustained power)', pl2: 'PL2 (short-term power)', pl4: 'PL4 (peak)', prochot: 'PROCHOT', ratl: 'RATL', thermal: 'Thermal', vr_tdc: 'Voltage regulator current', vr_thermalert: 'Voltage regulator temperature' };

export function IgpuPanel({ gpu, ts, className }: { gpu: GpuData | undefined; ts: number | null; className?: string }) {
  const stale = useIsStale(ts, 3000);
  const mobile = useMedia('(max-width: 639px)');
  const g = gpu?.igpu;
  if (!gpu)
    return (
      <Panel title="iGPU" live className={className}>
        <Skeleton lines={6} />
      </Panel>
    );
  if (!g)
    return (
      <Panel title="iGPU" className={className}>
        <SourceState q={gpu.igpuQ} title={t('iGPU could not be read')} />
      </Panel>
    );
  const engines = g.engines;
  const engKeys = engines ? [...ENGINE_ORDER.filter((k) => k in engines), ...Object.keys(engines).filter((k) => !ENGINE_ORDER.includes(k))] : [];
  return (
    <Panel
      title={`iGPU · ${g.name.replace(/^Intel\s+/, '')}`}
      meta={g.card}
      live
      stale={stale}
      staleTs={ts}
      className={className}
      bodyClassName="flex flex-col gap-4"
      footer={
        engines && g.sriov > 0 ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <Info className="size-3 flex-none" />
            <span className="truncate">{t('Load from SR-IOV virtual functions may not be included.')}</span>
          </span>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex items-center gap-4 sm:flex-col sm:items-center sm:gap-1">
          <Ring value={g.busy} warn={80} crit={95} size={mobile ? 4.75 : 6} label={t('Usage')} center={g.busy === null ? <span className="val text-xl text-fg-4">–</span> : <Value parts={f.pctParts(g.busy)} raw={g.busy} fmt={(n) => f.pctParts(n)} size="xl" />} />
          <Tip content={t('Usage = highest engine load (as in intel_gpu_top). RC6 is the sleep state, not a load measure.')}>
            <span className="num text-2xs text-fg-3">{t('RC6 {rc6} · awake {awake}', { rc6: f.pct(g.rc6), awake: f.pct(g.awake) })}</span>
          </Tip>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-5 gap-y-3">
          <Stat label={t('Actual clock')} sub={t('requested {cur} · max {max}', { cur: f.ghz(g.freq.cur), max: f.ghz(g.freq.max ?? g.freq.rp0) })}>
            <Value parts={f.ghzParts(g.freq.act)} raw={g.freq.act} fmt={(n) => f.ghzParts(n)} size="xl" minCh={6} />
          </Stat>
          <Stat label={t('Temperature')}>
            <Value parts={f.tempParts(gpu.igpuTemp.value)} size="xl" />
            <Pill tone="off" icon={false} tip={t('No dedicated sensor. Shows the CPU package temperature.')}>
              {t('= CPU package')}
            </Pill>
          </Stat>
          <Stat label={t('Power')}>
            <NaValue size="xl" label={t('not measurable')} reason={<>{gpu.igpuPower.reason ?? t('The iGPU has no power counter of its own.')} {t('Instead: CPU package power includes the iGPU.')}</>} />
          </Stat>
          <Stat label={t('Throttling')}>
            {g.throttle.length === 0 ? (
              <span className="text-base text-fg-2">{t('none')}</span>
            ) : (
              <span className="flex flex-wrap gap-1">
                {g.throttle.map((r) => (
                  <Pill key={r} tone="warn">
                    {THROTTLE[r] ? t(THROTTLE[r]) : r}
                  </Pill>
                ))}
              </span>
            )}
          </Stat>
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-baseline justify-between">
          <span className="label-micro">Engines</span>
          {g.enginesState.state !== 'ok' && <Pill tone={g.enginesState.state === 'error' ? 'crit' : 'na'} tip={g.enginesState.reason}>{g.enginesState.state === 'error' ? t('Source not responding') : t('not available')}</Pill>}
        </div>
        {engines ? (
          <ul className="flex flex-col gap-1.5">
            {engKeys.map((k) => (
              <li key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)_3.5rem] items-center gap-3 text-sm">
                <span className="truncate text-fg-2">{ENGINE_LABEL[k] ?? k}</span>
                <Bar value={engines[k]} warn={80} crit={95} />
                <span className="num text-right text-fg-1">{f.pct(engines[k], true)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <Unavailable compact title={t('No engine values')} reason={g.enginesState.reason ?? t('intel_gpu_top returns no readings.')} />
        )}
      </div>
    </Panel>
  );
}

export function DgpuPanel({ gpu, vms, className }: { gpu: GpuData | undefined; vms: Vm[] | undefined; className?: string }) {
  const d = gpu?.dgpu;
  // The passed-through GPU and its VM come from the server configuration; otherwise use the first VM with a GPU host device.
  const vm = d?.vm ? vms?.find((v) => v.name === d.vm) : vms?.find((v) => v.hostdevs.some((h) => isGpu(h.name)));
  const vmName = d?.vm || vm?.name || null;
  const dev = vm?.hostdevs.find((h) => isGpu(h.name));
  const name = d?.name || dev?.name || null;
  const off = vm && !vm.running;
  const nvidia = /nvidia|geforce|rtx|gtx|quadro/i.test(name ?? '');
  return (
    <Panel
      title={name ? `GPU · ${name}` : 'GPU'}
      className={className}
      actions={
        vmName ? (
          <Pill tone="na" tip={d?.reason}>
            {t('No host telemetry')}
          </Pill>
        ) : undefined
      }
      bodyClassName="flex flex-col"
    >
      {!gpu ? (
        <Skeleton lines={4} />
      ) : !vmName ? (
        <Unavailable className="flex-1" title={t('No GPU passthrough')} reason={t('No VM has a GPU assigned via passthrough.')} />
      ) : (
        <Unavailable
          className="flex-1"
          title={off ? t('Bound to VM {vm} (VM is off)', { vm: vmName }) : t('Passed through to VM {vm}', { vm: vmName })}
          reason={d?.reason ?? t('The card is bound to the VM via vfio and is invisible to the host. Usage, temperature and memory cannot be measured here.')}
          instead={
            <>
              {t('Read the values inside the VM')}
              {nvidia && (
                <>
                  {' '}
                  (<span className="num">nvidia-smi</span>)
                </>
              )}
            </>
          }
          detail={dev ? `PCI ${dev.addr} → VM ${vmName}` : undefined}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {vm ? <Pill tone={vm.running ? 'ok' : 'off'}>{vm.running ? t('running') : t('off')}</Pill> : <Pill tone="off">{t('VM unknown')}</Pill>}
              <Link to={`/vms?vm=${encodeURIComponent(vmName)}`} className="inline-flex items-center gap-1 text-sm text-accent-fg hover:underline">
                {t('Open VM {vm}', { vm: vmName })} <ArrowRight className="size-3.5" />
              </Link>
            </div>
          }
        />
      )}
    </Panel>
  );
}

export function SriovPanel({ gpu, className }: { gpu: GpuData | undefined; className?: string }) {
  const n = gpu?.igpu?.sriov;
  return (
    <Panel title="SR-IOV" meta={t('iGPU virtual functions')} className={className} bodyClassName="flex flex-col gap-3">
      {!gpu ? (
        <Skeleton lines={3} />
      ) : n === undefined || n === null ? (
        <NaValue reason={t('The count is unknown because the iGPU cannot be read.')} />
      ) : (
        <>
          <Stat label={t('Active VFs')} sub="sriov_numvfs">
            <span className="val text-2xl tracking-tight text-fg-1">{f.int(n)}</span>
          </Stat>
          {n > 0 && <Unavailable compact title={t('Addresses and consumers not tracked')} reason={t('The server only reports the number of virtual functions, not their PCI addresses or assignment.')} />}
        </>
      )}
    </Panel>
  );
}
