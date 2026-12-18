// RAM budget (DESIGN §6.7 budget bar): committed maximum per consumer vs. usage, thresholds, "no swap".
import { useState } from 'react';
import { Lock, TriangleAlert } from 'lucide-react';
import { Tip, Pill } from '@/components/ui';
import * as f from '@/lib/format';
import type { MemBudget, MemData } from '@/shell/types';
import { t } from '@/i18n';

const colorOf = (kind: string) => (kind === 'vm' ? 'var(--cc-series-3)' : kind === 'arc' ? 'var(--cc-series-8)' : kind === 'container' ? 'var(--cc-series-4)' : 'var(--cc-series-10)');

export function RamBudget({ budget, mem, compact }: { budget: MemBudget; mem?: MemData | null; compact?: boolean }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = budget.total;
  const usedPct = ((budget.total - budget.available) / total) * 100;
  const cachePct = (budget.cache / total) * 100;
  // commitment bar: segments proportional to each maximum
  const committedItems = budget.items.filter((i) => i.max);
  const restMax = Math.max(0, total - committedItems.reduce((a, i) => a + (i.max ?? 0), 0));
  const segs = [...committedItems.map((i) => ({ ...i, size: i.max! })), { id: 'rest', label: t('Available for other containers and the host'), kind: 'rest', max: restMax, used: null as number | null, size: restMax }];
  const tone = usedPct >= budget.thresholds.crit ? 'crit' : usedPct >= budget.thresholds.warn ? 'warn' : undefined;
  return (
    <div className="flex flex-col gap-3 @container">
      {/* usage */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="label-micro">{t('In use now')}</span>
          <span className="num text-xs text-fg-2">
            <span style={{ color: tone ? `var(--cc-${tone}-text)` : 'var(--cc-text-1)' }}>{f.ram(budget.used)}</span> {t('of')} {f.ram(total)} · {f.pct(usedPct)}
          </span>
        </div>
        <div className="relative h-3 overflow-hidden rounded-[3px] bg-bg-2 shadow-[inset_0_0_0_1px_var(--cc-line-1)]">
          <span className="absolute inset-y-0 left-0 transition-[width]" style={{ width: `${usedPct}%`, background: tone ? `var(--cc-${tone})` : 'var(--cc-accent)', transitionDuration: 'var(--cc-dur-value)' }} />
          <Tip content={t('Cache/buffers (reclaimable): {v}', { v: f.ram(budget.cache) })}>
            <span className="hatch absolute inset-y-0" style={{ left: `${usedPct}%`, width: `${Math.min(cachePct, 100 - usedPct)}%`, background: 'color-mix(in srgb, var(--cc-series-6) 22%, transparent)' }} />
          </Tip>
          {[budget.thresholds.warn, budget.thresholds.crit].map((p) => <b key={p} className="absolute inset-y-0 w-px bg-line-3" style={{ left: `${p}%` }} />)}
        </div>
      </div>
      {/* commitments */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="label-micro">{t('Committed (maximum per consumer)')}</span>
          <span className="num text-xs text-fg-2">{f.ram(budget.committed)} · {f.pct(budget.committedPct)}</span>
        </div>
        <div className="flex h-7 gap-[2px]">
          {segs.map((s) => {
            const w = (s.size / total) * 100;
            const fill = s.kind === 'vm' ? 1 : s.used !== null && s.max ? Math.min(1, s.used / s.max) : 0;
            const col = colorOf(s.kind);
            const dim = hover !== null && hover !== s.id;
            return (
              <Tip key={s.id} content={`${s.label} · ${t('maximum {v}', { v: f.ram(s.max) })}${s.used !== null ? ` · ${t('in use {v}', { v: f.ram(s.used) })}` : ''}${s.kind === 'vm' ? ` · ${t('fixed reservation')}` : ''}`}>
                <div
                  className={`relative overflow-hidden rounded-[3px] ${s.kind === 'rest' ? 'hatch' : ''}`}
                  style={{ width: `${w}%`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${col} 55%, transparent)`, opacity: dim ? 0.35 : 1, transition: 'opacity var(--cc-dur-2)' }}
                  onMouseEnter={() => setHover(s.id)}
                  onMouseLeave={() => setHover(null)}
                >
                  {s.kind !== 'rest' && <span className="absolute inset-y-0 left-0" style={{ width: `${fill * 100}%`, background: `color-mix(in srgb, ${col} 34%, transparent)`, borderRight: fill > 0 && fill < 1 ? `1.5px solid ${col}` : undefined, transition: 'width var(--cc-dur-value)' }} />}
                  {w > 9 && <span className="absolute inset-0 flex items-center px-1.5 text-2xs text-fg-1"><span className="truncate">{s.label.replace(/^VM /, '')}</span></span>}
                </div>
              </Tip>
            );
          })}
        </div>
      </div>
      {!compact && (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs @[34rem]:grid-cols-2">
          {budget.items.map((i) => (
            <li key={i.id} className="flex items-center gap-2" style={{ opacity: hover && hover !== i.id ? 0.35 : 1 }} onMouseEnter={() => setHover(i.id)} onMouseLeave={() => setHover(null)}>
              <span className="size-2 flex-none rounded-[2px]" style={{ background: colorOf(i.kind) }} />
              <span className="flex-1 truncate text-fg-2">{i.label}</span>
              {i.kind === 'vm' && <Lock className="size-3 text-fg-3" aria-label={t('fixed reservation')} />}
              <span className="num text-fg-1">{i.max ? f.ram(i.max) : f.ram(i.used)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-3">
        <Pill tone={budget.swap ? 'off' : 'warn'} icon={budget.swap ? false : <TriangleAlert aria-hidden />}>{budget.swap ? `Swap ${f.ram(budget.swap)}` : t('No swap')}</Pill>
        {mem?.arc && <span className="num">ARC {f.ram(mem.arc.size)} / {f.ram(mem.arc.cMax)}{mem.arc.hitRatio !== null ? ` · ${t('hit ratio {v}', { v: f.pct(mem.arc.hitRatio) })}` : ''}</span>}
        {!compact && <span className="basis-full">{budget.note}</span>}
      </div>
    </div>
  );
}
