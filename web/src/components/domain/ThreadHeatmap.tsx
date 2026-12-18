// Per-thread heatmap snapshot (DESIGN §6.6 form 1): P-core and E-core rows, grouped by owner.
import { Lock } from 'lucide-react';
import { heatLevel } from '@/lib/chartTheme';
import { Tip } from '@/components/ui';
import * as f from '@/lib/format';
import type { CpuData, CpuThread } from '@/shell/types';
import { t as tr } from '@/i18n';

// Owner labels come from the server: "Host", "VM <name>" or "VM a / VM b" when threads are shared.
const isHost = (owner: string) => /^Host/i.test(owner);
const isShared = (owner: string) => owner.includes('/');
function ownerColor(owner: string): string {
  if (isHost(owner)) return 'var(--cc-line-3)';
  if (isShared(owner)) return 'var(--cc-series-7)';
  return 'var(--cc-series-3)';
}
/** A VM owner whose threads no other owner uses (the Hardware page also checks that the VM is running). */
const exclusive = (owner: string) => !isHost(owner) && !isShared(owner);

function Cell({ t, onHover, dim }: { t: CpuThread; onHover?: (id: number | null) => void; dim?: boolean }) {
  const lvl = heatLevel(t.usage);
  const dark = lvl >= 5;
  return (
    <Tip content={tr('Thread {id} · {type}-core {core} · {usage} · {freq} · owned by {owner}', { id: t.id, type: t.type, core: t.core, usage: f.pct(t.usage), freq: f.ghz(t.freqMhz), owner: t.owner }) + (exclusive(t.owner) ? ` (${tr('exclusive')})` : '')}>
      <div
        className="relative flex h-[2.125rem] min-w-0 flex-1 items-center justify-center rounded-[3px] transition-[background-color,opacity]"
        style={{ background: lvl < 0 ? 'var(--cc-bg-2)' : `var(--cc-heat-${lvl})`, opacity: dim ? 0.35 : 1, transitionDuration: 'var(--cc-dur-value)' }}
        onMouseEnter={() => onHover?.(t.id)}
        onMouseLeave={() => onHover?.(null)}
      >
        <span className="num absolute left-1 top-0.5 text-[0.5rem] leading-none" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-3)' }}>{t.id}</span>
        <span className="num text-[0.6875rem]" style={{ color: dark ? 'var(--cc-text-on-accent)' : 'var(--cc-text-2)' }}>{t.usage === null ? '–' : Math.round(t.usage)}</span>
      </div>
    </Tip>
  );
}

function Group({ label, threads, onHover, hover }: { label: string; threads: CpuThread[]; onHover?: (id: number | null) => void; hover?: number | null }) {
  const col = ownerColor(label);
  return (
    <div className="flex min-w-0 flex-col gap-1" style={{ flex: threads.length }}>
      <div className="flex items-center gap-1 truncate text-2xs text-fg-3">
        {exclusive(label) && <Lock className="size-3" />}
        <span className="truncate">{label}{exclusive(label) ? ` · ${tr('exclusive')}` : ''}</span>
      </div>
      <div className="h-px w-full" style={{ background: col }} />
      <div className="flex gap-[3px]">
        {threads.map((t) => <Cell key={t.id} t={t} onHover={onHover} dim={hover !== null && hover !== undefined && hover !== t.id} />)}
      </div>
    </div>
  );
}

export function ThreadHeatmap({ cpu, onHover, hover, showLegend = true }: { cpu: CpuData; onHover?: (id: number | null) => void; hover?: number | null; showLegend?: boolean }) {
  const rows: { type: 'P' | 'E'; groups: { owner: string; threads: CpuThread[] }[] }[] = (['P', 'E'] as const).map((type) => {
    const ts = cpu.perThread.filter((t) => t.type === type);
    const groups: { owner: string; threads: CpuThread[] }[] = [];
    for (const t of ts) {
      const g = groups[groups.length - 1];
      if (g && g.owner === t.owner) g.threads.push(t);
      else groups.push({ owner: t.owner || tr('unknown'), threads: [t] });
    }
    return { type, groups };
  });
  return (
    <div className="flex flex-col gap-2.5">
      {rows.filter((r) => r.groups.length).map((r) => (
        <div key={r.type} className="flex items-end gap-2">
          <span className="num w-3 pb-2.5 text-xs text-fg-3">{r.type}</span>
          <div className="flex min-w-0 flex-1 gap-2">
            {r.groups.map((g, i) => <Group key={i} label={g.owner} threads={g.threads} onHover={onHover} hover={hover} />)}
          </div>
        </div>
      ))}
      {showLegend && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pl-5 text-2xs text-fg-3">
          <span className="inline-flex items-center gap-1.5">
            0 %
            <span className="flex">{[0, 1, 2, 3, 4, 5, 6].map((i) => <span key={i} className="h-2 w-3" style={{ background: `var(--cc-heat-${i})` }} />)}</span>
            100 %
          </span>
          <span className="num ml-auto">{tr('Clock')} {f.ghz(cpu.freq.avg)}{cpu.governor ? ` · Governor ${cpu.governor}` : ''}</span>
        </div>
      )}
    </div>
  );
}
