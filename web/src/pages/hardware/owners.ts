// Thread owners (from cpu.owners on the server, derived there from libvirt pins and configuration) and their colours.
import type { CpuData, Vm } from '@/shell/types';
import { parsePins } from './shared';

export interface Owner {
  label: string;
  cpus: number[];
  usage: number | null;
  /** matching VM (when the owner is a VM) */
  vm: Vm | null;
  /** running VM whose threads are not shared with any other running owner */
  exclusive: boolean;
  kind: 'host' | 'vm' | 'shared';
  /** rank among the VMs (for the 100/75/55 % shading) */
  vmRank: number;
}

export function matchVm(label: string, vms: Vm[] | undefined): Vm | null {
  if (!vms) return null;
  const l = label.replace(/^VM\s+/i, '').trim();
  return vms.find((v) => v.name === l) ?? vms.find((v) => l.split(/\s*\/\s*/)[0] === v.name) ?? null;
}

export function buildOwners(cpu: CpuData | undefined, vms: Vm[] | undefined): Owner[] {
  if (!cpu) return [];
  let rank = 0;
  return cpu.owners.map((o) => {
    const vm = matchVm(o.label, vms);
    const running = !!vm?.running;
    const host = /^host/i.test(o.label);
    const shared = /\//.test(o.label) || !!(vm && !running);
    // exclusive: running VM whose threads no other running owner uses
    const others = new Set<number>();
    for (const x of cpu.owners) if (x !== o) x.cpus.forEach((c) => others.add(c));
    if (vms) for (const v of vms) if (v.running && v !== vm) parsePins(v.pins).forEach((c) => others.add(c));
    const exclusive = running && !shared && o.cpus.every((c) => !others.has(c));
    const kind: Owner['kind'] = host ? 'host' : running && !shared ? 'vm' : 'shared';
    return { label: o.label, cpus: o.cpus, usage: o.usage, vm: vm ?? null, exclusive, kind, vmRank: kind === 'vm' ? rank++ : 0 };
  });
}

const VM_ALPHA = [1, 0.75, 0.55];

/** Bracket line colour (§6.6): host line-3, VMs series-3, shared owners series-7. */
export function ownerLine(o: Pick<Owner, 'kind' | 'vmRank'>): string {
  if (o.kind === 'host') return 'var(--cc-line-3)';
  if (o.kind === 'shared') return 'var(--cc-series-7)';
  const a = VM_ALPHA[Math.min(o.vmRank, 2)];
  return a === 1 ? 'var(--cc-series-3)' : `color-mix(in srgb, var(--cc-series-3) ${a * 100}%, transparent)`;
}

/** Chart colour (stacked CPU history): host series-10, VMs series-3 shaded, shared series-7. */
export function ownerSeriesColor(o: Pick<Owner, 'kind' | 'vmRank'>, series: string[], hexA: (c: string, a: number) => string): string {
  if (o.kind === 'host') return series[9];
  if (o.kind === 'shared') return series[6];
  return hexA(series[2], VM_ALPHA[Math.min(o.vmRank, 2)]);
}

/** Target when clicking an owner bracket. */
export function ownerTarget(o: Owner): string {
  if (o.vm) return `/vms?vm=${encodeURIComponent(o.vm.name)}`;
  if (o.kind === 'host') return '/docker';
  const vmName = o.label.split(/\s*\/\s*/)[0];
  return `/vms?vm=${encodeURIComponent(vmName)}`;
}

export const ownerOfThread = (owners: Owner[], id: number) => owners.find((o) => o.cpus.includes(id));
