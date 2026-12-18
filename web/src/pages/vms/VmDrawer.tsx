// VM details in the drawer (?vm=): CPU and network history, configuration, RAM forecast for VMs that are shut off.
import { useMemo, useState } from 'react';
import { t } from '@/i18n';
import { Drawer, Pill, Tabs, Segmented, TimeSeries, Skeleton, ErrorState, Inset } from '@/components/ui';
import { useHistory, type Range, RANGE_MS } from '@/lib/series';
import * as f from '@/lib/format';
import type { MemBudget, Vm } from '@/shell/types';
import { parsePins, cpuList, gapStep } from '../hardware/shared';
import { ThreadStrip } from './VmCard';
import { diskLocation, pinOverlaps, whatIf, isGpu } from './model';

const RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: '1 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
];

export function VmDrawer({ vm, vms, budget, threads, onClose }: { vm: Vm | null; vms: Vm[]; budget: MemBudget | undefined; threads: number; onClose: () => void }) {
  const [tab, setTab] = useState<'overview' | 'config'>('overview');
  const [range, setRange] = useState<Range>('1h');
  return (
    <Drawer
      open={!!vm}
      onClose={onClose}
      title={vm ? `VM ${vm.name}` : ''}
      status={vm && <Pill tone={vm.running ? 'ok' : 'off'}>{vm.running ? t('running') : t('off')}</Pill>}
      tabs={
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'overview', label: t('Overview') },
            { value: 'config', label: t('Configuration') },
          ]}
        />
      }
    >
      {vm && (tab === 'overview' ? <Overview vm={vm} vms={vms} budget={budget} threads={threads} range={range} setRange={setRange} /> : <Config vm={vm} />)}
      <p className="mt-6 text-xs text-fg-3">{t('Read-only. Manage VMs in the Unraid WebGUI.')}</p>
    </Drawer>
  );
}

function Overview({ vm, vms, budget, threads, range, setRange }: { vm: Vm; vms: Vm[]; budget: MemBudget | undefined; threads: number; range: Range; setRange: (r: Range) => void }) {
  const keys = useMemo(() => [`vm.${vm.name}.cpu`, `vm.${vm.name}.rx`, `vm.${vm.name}.tx`], [vm.name]);
  const extract = useMemo(() => (d: { vms: Vm[] }) => {
    const x = d.vms.find((v) => v.name === vm.name);
    return { [`vm.${vm.name}.cpu`]: x?.cpuOfVcpus, [`vm.${vm.name}.rx`]: x?.netRx, [`vm.${vm.name}.tx`]: x?.netTx };
  }, [vm.name]);
  const h = useHistory(keys, range, vm.running ? 'vms' : undefined, extract);
  const overlaps = pinOverlaps(vm, vms);
  const wi = !vm.running && budget ? whatIf(vm, budget, vms.filter((v) => v.running)) : null;
  const pins = parsePins(vm.pins);
  return (
    <div className="flex flex-col gap-5">
      {!vm.running && (wi || overlaps.length > 0) && (
        <Inset className="flex flex-col gap-2 p-3">
          <span className="label-micro">{t('If this VM starts now')}</span>
          {wi && (
            <div className="flex items-start gap-2 text-sm text-fg-2">
              <Pill tone={wi.tone}>{wi.short}</Pill>
            </div>
          )}
          {wi && <p className="text-sm text-fg-2">{wi.text}</p>}
          {overlaps.map((o) => (
            <Pill key={o.vm} tone="warn">{t('Pins overlap with VM {vm} ({threads})', { vm: o.vm, threads: cpuList(o.threads) })}</Pill>
          ))}
        </Inset>
      )}
      <div>
        <div className="label-micro mb-1.5">{t('Threads {list}', { list: cpuList(pins) })}</div>
        <ThreadStrip pins={pins} threads={threads} emulator={vm.emulatorPin ? parsePins({ e: vm.emulatorPin }) : []} overlap={overlaps.flatMap((o) => o.threads)} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="label-micro">{t('History')}</span>
        <Segmented size="sm" label={t('Time range')} value={range} options={RANGES.map((x) => ({ ...x, label: t(x.label) }))} onChange={setRange} />
      </div>
      {h.error ? (
        <ErrorState title={t('History could not be loaded')} reason={h.error} />
      ) : h.loading && !h.data[keys[0]] ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          <div>
            <div className="mb-1 text-xs text-fg-3">{t('CPU (share of vCPUs)')}</div>
            <TimeSeries series={[{ key: 'cpu', name: 'CPU', data: h.data[keys[0]] ?? [], color: 3, main: true }]} windowMs={RANGE_MS[range]} live={h.live} intervalMs={10000} yMode="percent" format={(v) => f.pct(v, true)} axisFormat={(v) => `${v}`} stepMs={gapStep(Math.max(h.step, 10000), range)} height="10rem" group="vm-drawer" ariaLabel={t('CPU history of VM {vm}', { vm: vm.name })} />
          </div>
          <div>
            <div className="mb-1 text-xs text-fg-3">{t('Network (received above, sent below)')}</div>
            <TimeSeries
              series={[
                { key: 'rx', name: t('Received'), data: h.data[keys[1]] ?? [], color: 1, main: true },
                { key: 'tx', name: t('Sent'), data: h.data[keys[2]] ?? [], color: 2, negative: true, area: true },
              ]}
              mirrored
              windowMs={RANGE_MS[range]}
              live={h.live}
              intervalMs={10000}
              format={(v) => f.rate(v)}
              axisFormat={(v) => f.rate(v)}
              stepMs={gapStep(Math.max(h.step, 10000), range)}
              height="10rem"
              group="vm-drawer"
              ariaLabel={t('Network traffic of VM {vm}', { vm: vm.name })}
            />
          </div>
          {!vm.running && !(h.data[keys[0]] ?? []).some((p) => p[1] !== null) && <p className="text-sm text-fg-3">{t('No values in this time range. The VM was not running during this period.')}</p>}
        </>
      )}
    </div>
  );
}

function Config({ vm }: { vm: Vm }) {
  const rows: [string, React.ReactNode][] = [
    [t('State'), vm.state],
    ['Autostart', vm.autostart ? t('yes') : t('no')],
    ['vCPU', `${vm.vcpus} · ${t('Threads {list}', { list: cpuList(parsePins(vm.pins)) })}`],
    [t('Emulator pin'), vm.emulatorPin ?? '–'],
    ['RAM', t('{v} reserved in full', { v: f.ram(vm.memory) })],
    [t('RAM on host (RSS)'), f.ram(vm.memoryRss)],
    [t('Operating system'), vm.os ?? '–'],
  ];
  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-fg-3">{k}</dt>
            <dd className="num text-fg-1">{v}</dd>
          </div>
        ))}
      </dl>
      <section>
        <h3 className="label-micro mb-1.5">{t('vCPU pins')}</h3>
        <table className="cc-table text-sm">
          <thead>
            <tr>
              <th scope="col">vCPU</th>
              <th scope="col">{t('Host thread')}</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(vm.pins).map(([k, v]) => (
              <tr key={k}>
                <td className="num">{k}</td>
                <td className="num">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h3 className="label-micro mb-1.5">Disks</h3>
        <ul className="flex flex-col gap-1.5 text-sm">
          {vm.disks.map((d) => (
            <li key={d.dev} className="flex flex-col">
              <span className="text-fg-1">
                <span className="num mr-2 text-fg-3">{d.dev}</span>
                {diskLocation(d.file).where}
              </span>
              <span className="num break-all text-xs text-fg-3">{d.file}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="label-micro mb-1.5">{t('Network')}</h3>
        <ul className="flex flex-col gap-1 text-sm">
          {vm.ifaces.map((i) => (
            <li key={i.mac} className="num text-fg-2">
              {i.mac} · {i.bridge ?? '–'}
              {i.dev ? ` · ${i.dev}` : ''}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="label-micro mb-1.5">{t('Passed-through devices')}</h3>
        {vm.hostdevs.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {vm.hostdevs.map((h) => (
              <li key={h.addr} className="text-fg-1">
                {h.name} <span className="num text-fg-3">{h.addr}</span>
                {isGpu(h.name) && <span className="ml-2 text-xs text-fg-3">{t('invisible to the host')}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-3">{t('none')}</p>
        )}
      </section>
    </div>
  );
}
