// VMs that are shut off (table with a computed hint) and "what if" (RAM bar with the VM drawn dashed).
import { Panel, Pill, Tip, Chip, EmptyState, Skeleton } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useMedia } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { MemBudget, Vm } from '@/shell/types';
import { cpuList } from '../hardware/shared';
import { pinOverlaps, whatIf, pinText } from './model';

export function OfflineTable({ off, vms, budget, hover, onHover, onOpen, className }: { off: Vm[]; vms: Vm[]; budget: MemBudget | undefined; hover: string | null; onHover: (n: string | null) => void; onOpen: (n: string) => void; className?: string }) {
  const mobile = useMedia('(max-width: 639px)');
  const running = vms.filter((v) => v.running);
  const hint = (vm: Vm) => {
    const wi = budget ? whatIf(vm, budget, running) : null;
    const ov = pinOverlaps(vm, vms);
    return (
      <span className="flex flex-wrap gap-1">
        {wi ? (
          <Pill tone={wi.tone} tip={wi.text}>
            {wi.short}
          </Pill>
        ) : (
          <span className="text-fg-4">–</span>
        )}
        {ov.map((o) => (
          <Pill key={o.vm} tone="warn">
            {t('Pins overlap with VM {vm} ({threads})', { vm: o.vm, threads: cpuList(o.threads) })}
          </Pill>
        ))}
      </span>
    );
  };
  return (
    <Panel title={t('Shut off')} meta={tn(off.length, '{n} VM', '{n} VMs')} className={className} flush>
      {off.length === 0 ? (
        <EmptyState title={t('No VMs are shut off')} ok />
      ) : mobile ? (
        <div className="flex flex-col gap-2 p-2">
          {off.map((vm) => (
            <button key={vm.name} type="button" className="cc-panel-inset px-3 py-2.5 text-left" onClick={() => onOpen(vm.name)} onFocus={() => onHover(vm.name)}>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-fg-1">{vm.name}</span>
                <span className="num text-fg-1">{f.ram(vm.memory)}</span>
              </div>
              <div className="num mt-1 text-xs text-fg-3">
                {vm.vcpus} vCPU · {t('Threads {list}', { list: pinText(vm) })}
              </div>
              <div className="mt-1.5">{hint(vm)}</div>
            </button>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="cc-table" style={{ tableLayout: 'fixed', minWidth: '40rem' }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: '22%' }}>Name</th>
                <th scope="col" style={{ width: '16%' }}>vCPU</th>
                <th scope="col" className="r" style={{ width: '6rem' }}>RAM</th>
                <th scope="col" className="r" style={{ width: '4.5rem' }}>Disks</th>
                <th scope="col">{t('Note')}</th>
              </tr>
            </thead>
            <tbody onMouseLeave={() => onHover(null)}>
              {off.map((vm) => (
                <tr key={vm.name} data-clickable="1" data-selected={hover === vm.name ? '1' : undefined} onMouseEnter={() => onHover(vm.name)} onClick={() => onOpen(vm.name)}>
                  <td className="text-fg-1">{vm.name}</td>
                  <td className="num">
                    {vm.vcpus} <span className="text-fg-3">· {pinText(vm)}</span>
                  </td>
                  <td className="r num">{f.ram(vm.memory)}</td>
                  <td className="r num">{vm.disks.length}</td>
                  <td style={{ maxWidth: 'none', whiteSpace: 'normal', height: 'auto', paddingBlock: '0.375rem' }}>{hint(vm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function WhatIfPanel({ off, vms, budget, selected, onSelect, className }: { off: Vm[]; vms: Vm[]; budget: MemBudget | undefined; selected: string | null; onSelect: (n: string | null) => void; className?: string }) {
  const vm = off.find((v) => v.name === selected) ?? null;
  const running = vms.filter((v) => v.running);
  if (!budget)
    return (
      <Panel title={t('What if')} className={className}>
        <Skeleton lines={4} />
      </Panel>
    );
  const total = budget.total;
  const vmMem = running.reduce((a, v) => a + (v.memory ?? 0), 0);
  const usedNow = total - budget.available;
  const rest = Math.max(0, usedNow - vmMem);
  const wi = vm ? whatIf(vm, budget, running) : null;
  const pct = (b: number) => `${Math.max(0, Math.min(100, (b / total) * 100))}%`;
  const addW = vm?.memory ? Math.min(vm.memory, Math.max(0, total - usedNow)) : 0;
  const overflow = vm?.memory ? Math.max(0, usedNow + vm.memory - total) : 0;
  const tone = wi?.tone ?? 'ok';
  const lineCol = tone === 'crit' ? 'var(--cc-crit)' : tone === 'warn' ? 'var(--cc-warn)' : 'var(--cc-series-3)';
  return (
    <Panel title={t('What if')} meta={t('Starting a VM that is shut off')} className={className} bodyClassName="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {off.map((v) => (
          <Chip key={v.name} active={v.name === selected} onClick={() => onSelect(v.name === selected ? null : v.name)} count={f.ram(v.memory)}>
            {v.name}
          </Chip>
        ))}
      </div>
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="label-micro">RAM {f.ram(total)}</span>
          <span className="num text-xs text-fg-2">{t('used {used} · of which VMs {vms}', { used: f.ram(usedNow), vms: f.ram(vmMem) })}</span>
        </div>
        <div className="relative h-7 overflow-hidden rounded-[3px] bg-bg-2 shadow-[inset_0_0_0_1px_var(--cc-line-1)]">
          <Tip content={t('Running VMs (fixed): {list}', { list: running.map((v) => `${v.name} ${f.ram(v.memory)}`).join(', ') || t('none') })}>
            <span className="absolute inset-y-0 left-0" style={{ width: pct(vmMem), background: 'color-mix(in srgb, var(--cc-series-3) 34%, transparent)', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--cc-series-3) 55%, transparent)' }} />
          </Tip>
          <Tip content={t('Other usage (containers, ARC, Unraid): {v}', { v: f.ram(rest) })}>
            <span className="absolute inset-y-0" style={{ left: pct(vmMem), width: pct(rest), background: 'color-mix(in srgb, var(--cc-series-10) 30%, transparent)' }} />
          </Tip>
          {vm && addW > 0 && (
            <span className="absolute inset-y-0 rounded-[3px]" style={{ left: pct(usedNow), width: pct(addW), border: `1.5px dashed ${lineCol}`, background: `color-mix(in srgb, ${lineCol} 12%, transparent)` }} />
          )}
          {[budget.thresholds.warn, budget.thresholds.crit].map((p) => (
            <b key={p} className="absolute inset-y-0 w-px bg-line-3" style={{ left: `${p}%` }} />
          ))}
        </div>
        <div className="num mt-1 flex justify-between text-2xs text-fg-3">
          <span>0</span>
          <span>{t('Warning {warn} % · critical {crit} %', { warn: budget.thresholds.warn, crit: budget.thresholds.crit })}</span>
        </div>
      </div>
      {vm && wi ? (
        <div className="flex flex-col gap-1.5">
          <div>
            <Pill tone={wi.tone}>{wi.short}</Pill>
          </div>
          <p className="text-sm text-fg-2">{wi.text}</p>
          {overflow > 0 && <p className="num text-xs text-crit-fg">{t('Shortfall {v}', { v: f.ram(overflow) })}</p>}
        </div>
      ) : (
        <p className="text-sm text-fg-3">{t('Hover a VM in the table or select one above. The calculation uses the memory available now; VM memory is reserved in full and there is no swap.')}</p>
      )}
    </Panel>
  );
}
