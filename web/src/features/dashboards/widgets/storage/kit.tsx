// Shared pieces of the Storage widgets (spec §7.5): disk selection setting, ordering, fill levels, temperature
// helpers. Data comes from topic `storage` (Unraid emhttp state, re-published with live I/O every 3 s).
import { t } from '@/i18n';
import { tempKind } from '@/components/domain';
import { tempLevel, tempStatus } from '@/lib/chartTheme';
import type { Disk, StorageData } from '@/shell/types';
import type { Option, OptionsContext, SettingDef } from '../types';
import { SECTION } from '../common';
import { readSelection } from '../network/kit';
import { storageGroups } from '@/pages/overview/data';

/** Topic `storage` is re-published together with the disk I/O every 3 s. */
export const STORAGE_MS = 3000;

const ROLE_ORDER: Record<string, number> = { Parity: 0, Data: 1, Cache: 2, Flash: 3 };

/** Parity, data disks, pools, flash; by name inside a role (disk2 before disk10). */
export function sortDisks(disks: readonly Disk[]): Disk[] {
  return [...disks].sort((a, b) => (ROLE_ORDER[a.role] ?? 2.5) - (ROLE_ORDER[b.role] ?? 2.5) || (a.pool ?? '').localeCompare(b.pool ?? '') || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function fillPct(d: Disk): number | null {
  return d.fsSize && d.fsUsed !== null ? (d.fsUsed / d.fsSize) * 100 : null;
}

function diskOptions(ctx: OptionsContext, filter?: (d: Disk) => boolean): Option[] {
  const st = ctx.latest<StorageData>('storage');
  return sortDisks((st?.disks ?? []).filter((d) => !filter || filter(d))).map((d) => ({ value: d.name, label: d.name, hint: d.pool ? `${d.role} · ${d.pool}` : d.role }));
}

/** Disk multi-select; empty = all (with the widget's own exclusions, e.g. no flash for temperatures). */
export function disksSetting(opts: { help?: string; filter?: (d: Disk) => boolean } = {}): SettingDef {
  return { key: 'disks', tab: 'data', section: SECTION.source, label: 'Disks', help: opts.help, control: { kind: 'multi', options: (ctx) => diskOptions(ctx, opts.filter), auto: true }, default: [] };
}

/**
 * Disks of a widget: the selection in stored order (unknown names are reported as missing), or every disk that
 * passes `auto` in natural order.
 */
export function selectDisks(st: StorageData | undefined, setting: unknown, auto: (d: Disk) => boolean = () => true): { disks: Disk[]; missing: string[] } {
  const all = st?.disks ?? [];
  const sel = readSelection(setting);
  if (!sel) return { disks: sortDisks(all.filter(auto)), missing: [] };
  const disks: Disk[] = [];
  const missing: string[] = [];
  for (const n of sel) {
    const d = all.find((x) => x.name === n);
    if (d) disks.push(d);
    else missing.push(n);
  }
  return { disks, missing };
}

/** Temperature edge colour (DS §2.5 temperature scale) and text tone of a disk temperature. */
export function tempEdge(d: Disk): { edge: string; color: string; tone: 'warn' | 'crit' | undefined } {
  const lvl = tempLevel(d.temp, tempKind(d.kind));
  const st = tempStatus(d.temp, tempKind(d.kind));
  return {
    edge: lvl >= 0 ? `var(--cc-temp-${lvl})` : 'var(--cc-line-2)',
    color: d.temp === null ? 'var(--cc-text-4)' : st && st !== 'ok' ? `var(--cc-${st}-text)` : 'var(--cc-text-1)',
    tone: st === 'warn' || st === 'crit' ? st : undefined,
  };
}

/** Why a disk has no temperature: spun down, no sensor (flash), or simply no value. */
export function noTempReason(d: Disk): string {
  return d.kind === 'flash' ? t('no temperature sensor') : d.spundown ? t('spun down') : t('no value');
}

/** Warning / critical temperatures per disk kind (as the Storage page): HDD 45/55, NVMe 60/70, SSD 50/60 °C. */
export const TEMP_LIMITS: Record<string, [number, number]> = { hdd: [45, 55], nvme: [60, 70], ssd: [50, 60] };

/** "Array" plus every pool with its summed size and usage (the Overview's grouping). */
export { storageGroups };

/** Pool select options: Array plus the pools of the current payload. */
export function poolOptions(ctx: OptionsContext): Option[] {
  const st = ctx.latest<StorageData>('storage');
  const names = st ? storageGroups(st).map((g) => g.name) : [];
  if (!names.includes('Array')) names.unshift('Array');
  return names.map((n) => ({ value: n, label: n }));
}
