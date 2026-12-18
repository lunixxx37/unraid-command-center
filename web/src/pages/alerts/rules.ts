// Rule model (mirrored from server/src/alerts/engine.ts) and helpers for display, preview and navigation targets.
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Alert } from '@/shell/types';

export type Level = 'info' | 'warn' | 'crit';
export interface MetricRule { id: string; name: string; kind: 'metric'; metric: string; op: '>' | '<'; warn: number | null; crit: number | null; forSec: number; hyst: number; enabled: boolean; notify: boolean }
export interface EventRule { id: string; name: string; kind: 'event'; event: string; level: Level; enabled: boolean; notify: boolean; threshold?: number; windowMin?: number }
export type Rule = MetricRule | EventRule;
export interface MetricInfo { label: string; unit: string; current: { subject: string; value: number | null }[] }
export interface RulesResp { rules: Rule[]; metrics: Record<string, MetricInfo>; events: Record<string, string> }

/** Level names; getters so the text follows the active language. */
export const LEVEL_LABEL: Record<Level, string> = {
  get crit() { return t('Critical'); },
  get warn() { return t('Warning'); },
  get info() { return t('Notice'); },
};
export const LEVEL_RANK: Record<Level, number> = { crit: 0, warn: 1, info: 2 };

/** Number with the rule's unit (locale-aware). */
export function fmtVal(v: number | null | undefined, unit: string): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  const d = Math.abs(v) < 10 && !Number.isInteger(v) ? 1 : 0;
  return `${f.dec(v, d)}${f.NNBSP}${unit}`;
}

export const DURATIONS = [0, 10, 30, 60, 120, 300, 600, 900, 1800, 3600];
export const durLabel = (s: number) => (s === 0 ? t('immediately') : f.duration(s));

/** Condition as a short sentence for the rule table. */
export function conditionText(r: Rule, info: RulesResp): string {
  if (r.kind === 'metric') {
    const m = info.metrics[r.metric];
    const unit = m?.unit ?? '';
    const thr = [r.warn !== null ? t('{value} (warning)', { value: fmtVal(r.warn, unit) }) : null, r.crit !== null ? t('{value} (critical)', { value: fmtVal(r.crit, unit) }) : null].filter(Boolean).join(' / ');
    const cond = `${m?.label ?? r.metric} ${r.op} ${thr || '–'}`;
    return r.forSec ? t('{condition} for longer than {duration}', { condition: cond, duration: f.duration(r.forSec) }) : cond;
  }
  const base = info.events[r.event] ?? r.event;
  if (r.event === 'login.failed' && r.threshold) return t('{event}: {n} or more in {min} min', { event: base, n: r.threshold, min: r.windowMin ?? 10 });
  if (r.event === 'service.down' && r.threshold) return t('{event}: {n} or more consecutive failures', { event: base, n: r.threshold });
  return base;
}

/** Highest level a rule can raise. */
export function ruleLevel(r: Rule): Level | null {
  if (r.kind === 'event') return r.level;
  return r.crit !== null ? 'crit' : r.warn !== null ? 'warn' : null;
}

/** Evaluates a current value against the thresholds (ignoring duration). */
export function evalNow(r: MetricRule, v: number | null): Level | 'ok' | null {
  if (v === null || !Number.isFinite(v)) return null;
  const over = (t: number | null) => t !== null && (r.op === '>' ? v > t : v < t);
  return over(r.crit) ? 'crit' : over(r.warn) ? 'warn' : 'ok';
}

/** History key (/api/history) for metric + subject, if recorded. */
export function historyKey(metric: string, subject: string, pingTargets: { id: string; label: string }[]): { key: string; scale: number } | null {
  switch (metric) {
    case 'cpu.total':
    case 'mem.usedPct':
    case 'cpu.temp':
      return { key: metric, scale: 1 };
    case 'disk.temp.hdd':
    case 'disk.temp.nvme':
    case 'disk.temp.ssd':
      return { key: `disk.${subject}.temp`, scale: 1 };
    case 'disk.used':
      return { key: `disk.${subject}.usedPct`, scale: 1 };
    case 'net.rx':
      return { key: `net.${subject}.rx`, scale: 8 / 1e6 };
    case 'net.tx':
      return { key: `net.${subject}.tx`, scale: 8 / 1e6 };
    case 'ping.loss':
    case 'ping.rtt': {
      const t = pingTargets.find((p) => p.label === subject);
      return t ? { key: `ping.${t.id}.${metric === 'ping.loss' ? 'loss' : 'rtt'}`, scale: 1 } : null;
    }
    default:
      return null;
  }
}

/** How often would the rule have fired in the history? Duration condition and hysteresis are simulated. */
export function simulate(r: MetricRule, pts: [number, number | null][], stepMs: number): { warn: number; crit: number; spans: [number, number, Level][] } {
  let warn = 0, crit = 0;
  const spans: [number, number, Level][] = [];
  const over = (v: number, t: number | null) => t !== null && (r.op === '>' ? v > t : v < t);
  const clear = (v: number, t: number) => (r.op === '>' ? v < t - r.hyst : v > t + r.hyst);
  let pendingSince: number | null = null;
  let open: { start: number; level: Level } | null = null;
  for (const [ts, v] of pts) {
    if (v === null) {
      pendingSince = null;
      continue;
    }
    const lvl: Level | null = over(v, r.crit) ? 'crit' : over(v, r.warn) ? 'warn' : null;
    if (lvl) {
      if (pendingSince === null) pendingSince = ts;
      if (!open && ts - pendingSince + stepMs >= r.forSec * 1000) {
        open = { start: pendingSince, level: lvl };
        lvl === 'crit' ? crit++ : warn++;
      } else if (open && lvl === 'crit' && open.level === 'warn') {
        open.level = 'crit';
        crit++;
      }
    } else {
      pendingSince = null;
      if (open) {
        const thr = open.level === 'crit' ? r.crit ?? r.warn : r.warn ?? r.crit;
        if (thr === null || clear(v, thr)) {
          spans.push([open.start, ts, open.level]);
          open = null;
        }
      }
    }
  }
  if (open && pts.length) spans.push([open.start, pts[pts.length - 1][0], open.level]);
  return { warn, crit, spans };
}

/** Navigation target for the cause of an alert. */
export function causeLink(a: Alert, rule: Rule | undefined): string | null {
  const s = a.subject ?? '';
  const m = rule?.kind === 'metric' ? rule.metric : null;
  const e = rule?.kind === 'event' ? rule.event : null;
  if (e === 'container.crash' || e === 'container.oom' || e === 'container.unhealthy' || m === 'ctr.memPct') return `/docker?c=${encodeURIComponent(s)}`;
  if (e === 'service.down') return `/services?s=${encodeURIComponent(s)}`;
  if (e === 'smart.issue' || e === 'array.disk' || e === 'parity.errors' || m?.startsWith('disk.')) return '/storage';
  if (e === 'login.failed' || e === 'login.public') return '/security';
  if (e === 'outage') return '/logs';
  if (m === 'cpu.total' || m === 'mem.usedPct' || m === 'cpu.temp') return '/hardware';
  if (m === 'net.rx' || m === 'net.tx') return '/traffic';
  if (m === 'ping.loss' || m === 'ping.rtt') return '/network';
  return null;
}

/** Channels that were actually notified (from `notified`). */
export function notifiedChannels(a: Alert): { opened: string[]; failed: string[] } {
  try {
    const n = a.notified ? JSON.parse(a.notified) : null;
    const r = (n?.opened?.result ?? {}) as Record<string, string>;
    return { opened: Object.entries(r).filter(([, v]) => v === 'ok').map(([k]) => k), failed: Object.entries(r).filter(([, v]) => v !== 'ok').map(([k]) => k) };
  } catch {
    return { opened: [], failed: [] };
  }
}
