// Calculations for the VMs page: pins, RAM forecast ("what if"), storage locations.
import type { MemBudget, Vm } from '@/shell/types';
import { t } from '@/i18n';
import { parsePins, cpuList } from '../hardware/shared';
import * as f from '@/lib/format';

export interface Overlap { vm: string; threads: number[] }

/** Overlap of a VM's pins with running VMs. */
export function pinOverlaps(vm: Vm, vms: Vm[]): Overlap[] {
  const mine = new Set(parsePins(vm.pins));
  return vms
    .filter((o) => o.running && o.name !== vm.name)
    .map((o) => ({ vm: o.name, threads: parsePins(o.pins).filter((t) => mine.has(t)) }))
    .filter((o) => o.threads.length > 0);
}

export interface WhatIf {
  /** memory that would still be available after the start */
  availableAfter: number;
  /** usage in % after the start */
  usedPctAfter: number;
  /** headroom up to the warning threshold (negative = threshold exceeded) */
  reserveToWarn: number;
  tone: 'ok' | 'warn' | 'crit';
  text: string;
  short: string;
}

/** Hint: available RAM minus the VM's RAM, checked against the thresholds (§7.3). VM memory is reserved in full, no swap. */
export function whatIf(vm: Vm, budget: MemBudget, running: Vm[]): WhatIf | null {
  if (!vm.memory) return null;
  const availableAfter = budget.available - vm.memory;
  const usedPctAfter = ((budget.total - availableAfter) / budget.total) * 100;
  const warnBytes = budget.total * (1 - budget.thresholds.warn / 100);
  const reserveToWarn = availableAfter - warnBytes;
  // Name the running VMs the new one would have to fit next to (one by name, several by count).
  const others = running.filter((v) => v.name !== vm.name);
  const noFit = others.length === 1 ? t('does not fit next to VM {vm}', { vm: others[0].name }) : others.length > 1 ? t('does not fit next to {n} running VMs', { n: others.length }) : t('does not fit');
  const vars = { vm: vm.name, pct: f.pct(usedPctAfter), left: f.ram(availableAfter) };
  if (availableAfter <= 0)
    return { availableAfter, usedPctAfter, reserveToWarn, tone: 'crit', short: noFit, text: t('VM {vm} needs {mem} reserved in full, {avail} is available. Starting it would exhaust memory; without swap the server would freeze.', { vm: vm.name, mem: f.ram(vm.memory), avail: f.ram(budget.available) }) };
  if (usedPctAfter >= budget.thresholds.crit)
    return { availableAfter, usedPctAfter, reserveToWarn, tone: 'crit', short: noFit, text: t('With VM {vm}, {pct} would be in use, above the critical threshold of {th} %. {left} would remain.', { ...vars, th: budget.thresholds.crit }) };
  if (usedPctAfter >= budget.thresholds.warn)
    return { availableAfter, usedPctAfter, reserveToWarn, tone: 'warn', short: t('tight: above warning threshold'), text: t('With VM {vm}, {pct} would be in use, above the warning threshold of {th} %. {left} would remain.', { ...vars, th: budget.thresholds.warn }) };
  return { availableAfter, usedPctAfter, reserveToWarn, tone: 'ok', short: t('fits: {v} headroom left', { v: f.ram(reserveToWarn) }), text: t('With VM {vm}, {pct} would be in use. {v} would remain before the warning threshold of {th} %.', { ...vars, v: f.ram(reserveToWarn), th: budget.thresholds.warn }) };
}

/** Storage location of a vdisk path: share or pool. */
export function diskLocation(file: string): { where: string; share: string | null } {
  const m = /^\/mnt\/([^/]+)\/([^/]+)/.exec(file);
  if (!m) return { where: t('unknown'), share: null };
  if (m[1] === 'user') return { where: `Share ${m[2]}`, share: m[2] };
  return { where: `Pool ${m[1]}`, share: m[2] };
}

export const pinText = (vm: Vm) => {
  const p = parsePins(vm.pins);
  return p.length ? cpuList(p) : '–';
};

export const isGpu = (name: string) => /nvidia|rtx|gtx|radeon|geforce|vga|gpu/i.test(name) && !/audio/i.test(name);
