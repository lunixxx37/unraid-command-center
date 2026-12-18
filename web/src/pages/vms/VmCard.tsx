// VM card (running): status, CPU/RAM rings, thread strip, history sparklines, disks, passthrough.
import { ArrowDown, ArrowUp, Cpu, HardDrive, Lock } from 'lucide-react';
import { t } from '@/i18n';
import { Panel, Ring, Value, Pill, Sparkline, Bar, Tip } from '@/components/ui';
import { useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { Vm } from '@/shell/types';
import { parsePins, cpuList } from '../hardware/shared';
import { diskLocation, isGpu, type Overlap } from './model';

export function ThreadStrip({ pins, threads, emulator, color = 'var(--cc-series-3)', overlap }: { pins: number[]; threads: number; emulator?: number[]; color?: string; overlap?: number[] }) {
  return (
    <div className="flex gap-[2px]" role="img" aria-label={t('Threads {list}', { list: cpuList(pins) })}>
      {Array.from({ length: threads }, (_, i) => {
        const own = pins.includes(i);
        const ov = overlap?.includes(i);
        const emu = emulator?.includes(i);
        return (
          <Tip key={i} content={[t('Thread {id}', { id: i }), own && t('vCPU of this VM'), emu && t('emulator thread'), ov && t('overlaps with a running VM')].filter(Boolean).join(' · ')}>
            <span
              className="num flex h-5 min-w-0 flex-1 items-center justify-center rounded-[2px] text-[0.5625rem]"
              style={{
                background: own ? `color-mix(in srgb, ${ov ? 'var(--cc-warn)' : color} 34%, transparent)` : 'var(--cc-bg-2)',
                boxShadow: own ? `inset 0 0 0 1px ${ov ? 'var(--cc-warn)' : color}` : emu ? 'inset 0 0 0 1px var(--cc-line-3)' : undefined,
                color: own ? 'var(--cc-text-1)' : 'var(--cc-text-4)',
              }}
            >
              {i}
            </span>
          </Tip>
        );
      })}
    </div>
  );
}

export function VmCard({ vm, threads, hist, exclusive, overlaps, onOpen, stale, staleTs, className }: { vm: Vm; threads: number; hist: { cpu: (number | null)[]; rx: (number | null)[]; tx: (number | null)[] }; exclusive: boolean; overlaps: Overlap[]; onOpen: () => void; stale?: boolean; staleTs?: number | null; className?: string }) {
  const mobile = useMedia('(max-width: 639px)');
  const pins = parsePins(vm.pins);
  const emu = vm.emulatorPin ? parsePins({ e: vm.emulatorPin }) : [];
  const ramPct = vm.memory && vm.memoryRss ? Math.min(100, (vm.memoryRss / vm.memory) * 100) : null;
  const gpus = vm.hostdevs.filter((h) => isGpu(h.name));
  return (
    <Panel
      title={`VM ${vm.name}`}
      meta={`${vm.vcpus} vCPU`}
      live
      stale={stale}
      staleTs={staleTs}
      className={className}
      onClick={onOpen}
      actions={
        <>
          {gpus.length > 0 && <Pill tone="off" icon={false}>{t('GPU passthrough')}</Pill>}
          <Pill tone="ok">{t('running')}</Pill>
        </>
      }
      bodyClassName="flex flex-col gap-4"
    >
      {mobile ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="mb-1 flex justify-between text-xs"><span className="label-micro">CPU</span><span className="num text-fg-1">{f.pct(vm.cpuOfVcpus)}</span></div>
            <Bar value={vm.cpuOfVcpus} warn={80} crit={95} />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs"><span className="label-micro">{t('RAM (fixed)')}</span><span className="num text-fg-1">{f.ram(vm.memory)}</span></div>
            <Bar value={ramPct} />
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <Ring value={vm.cpuOfVcpus} warn={80} crit={95} size={5.5} label="CPU" center={<Value parts={f.pctParts(vm.cpuOfVcpus)} raw={vm.cpuOfVcpus} fmt={(n) => f.pctParts(n)} size="xl" />} />
          <Tip content={t('fixed reservation {mem} · used on host (RSS) {rss}', { mem: f.ram(vm.memory), rss: f.ram(vm.memoryRss) })}>
            <div>
              <Ring value={ramPct} size={5.5} label={t('RAM (fixed)')} center={<Value parts={f.ramParts(vm.memory)} size="lg" />} />
            </div>
          </Tip>
          <div className="min-w-0 flex-1">
            <div className="label-micro mb-1">CPU 1 h</div>
            <Sparkline data={hist.cpu} color={3} height={2.75} percent live ariaLabel={t('CPU {name} last hour', { name: vm.name })} intervalMs={10000} />
            <div className="num mt-1 text-2xs text-fg-3">{t('Host view: {pct} of one thread', { pct: f.pct(vm.cpu) })}</div>
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-2xs text-fg-3">
          {exclusive && <Lock className="size-3" aria-label={t('exclusive')} />}
          <span>{[t('Threads {list}', { list: cpuList(pins) }), exclusive && t('exclusive'), emu.length > 0 && t('emulator {list}', { list: cpuList(emu) })].filter(Boolean).join(' · ')}</span>
        </div>
        <ThreadStrip pins={pins} threads={threads} emulator={emu} overlap={overlaps.flatMap((o) => o.threads)} />
        {overlaps.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {overlaps.map((o) => (
              <Pill key={o.vm} tone="warn">{t('Pins overlap with VM {vm} ({threads})', { vm: o.vm, threads: cpuList(o.threads) })}</Pill>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="label-micro">{t('Network')}</div>
          <div className="num flex flex-wrap gap-x-3 text-sm text-fg-1">
            <span className="inline-flex items-center gap-1"><ArrowDown className="size-3 text-fg-3" />{f.rate(vm.netRx)}</span>
            <span className="inline-flex items-center gap-1"><ArrowUp className="size-3 text-fg-3" />{f.rate(vm.netTx)}</span>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1">
            <Sparkline data={hist.rx} color={1} height={1.5} intervalMs={10000} ariaLabel={t('Received, last hour')} />
            <Sparkline data={hist.tx} color={2} height={1.5} intervalMs={10000} ariaLabel={t('Sent, last hour')} />
          </div>
        </div>
        <div className="min-w-0">
          <div className="label-micro">{t('Disk I/O')}</div>
          <div className="num flex flex-wrap gap-x-3 text-sm text-fg-1">
            <span>R {f.io(vm.diskRead)}</span>
            <span>W {f.io(vm.diskWrite)}</span>
          </div>
        </div>
      </div>

      <div>
        <div className="label-micro mb-1">Disks</div>
        <ul className="flex flex-col gap-0.5">
          {vm.disks.map((d) => {
            const loc = diskLocation(d.file);
            return (
              <li key={d.dev} className="grid grid-cols-[2.25rem_minmax(0,auto)_minmax(0,1fr)] items-center gap-2 text-xs">
                <span className="num text-fg-3">{d.dev}</span>
                <span className="truncate text-fg-2">{loc.where}</span>
                <span className="num truncate text-fg-3" title={d.file}>{d.file.split('/').pop()}</span>
              </li>
            );
          })}
        </ul>
      </div>

      {vm.hostdevs.length > 0 && (
        <div>
          <div className="label-micro mb-1">{t('Passed through')}</div>
          <ul className="flex flex-col gap-0.5">
            {vm.hostdevs.map((h) => (
              <li key={h.addr} className="flex items-center gap-2 text-xs">
                {isGpu(h.name) ? <Cpu className="size-3 text-fg-3" /> : <HardDrive className="size-3 text-fg-3" />}
                <span className="text-fg-1">{h.name}</span>
                <span className="num text-fg-3">{h.addr}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
