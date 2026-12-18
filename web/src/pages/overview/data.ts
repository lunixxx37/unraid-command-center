// Derivations from server data for the Overview (no substitute values, only reshaping).
import { t } from '@/i18n';
import type { Container, EventItem, LogRow, StorageData } from '@/shell/types';

/** Container state → status tone (running / unhealthy / stopped / crashed / restarting). */
export function containerTone(c: Container): 'ok' | 'warn' | 'crit' | 'off' {
  if (c.state === 'running') return c.health === 'unhealthy' ? 'warn' : 'ok';
  if (c.state === 'restarting') return 'warn';
  if (isCrashed(c)) return 'crit';
  return 'off';
}

/** Crashed: exited with an error code or OOM. 137/143 are regular stop signals (SIGKILL/SIGTERM). */
export function isCrashed(c: Container): boolean {
  if (c.state !== 'exited' && c.state !== 'dead') return false;
  if (c.oomKilled) return true;
  return c.exitCode !== null && c.exitCode !== 0 && c.exitCode !== 137 && c.exitCode !== 143;
}

export function containerStateWord(c: Container): string {
  if (c.state === 'running') return c.health === 'unhealthy' ? t('unhealthy') : t('running');
  if (c.state === 'restarting') return t('restarting');
  if (isCrashed(c)) return t('crashed');
  if (c.state === 'paused') return t('paused');
  if (c.state === 'created') return t('created');
  return t('stopped');
}

/** Fill level per area: the array (data disks) and each pool. */
export function storageGroups(st: StorageData): { name: string; size: number; used: number; pct: number | null }[] {
  const m = new Map<string, { size: number; used: number }>();
  for (const d of st.disks) {
    const g = d.pool ?? (d.role === 'Data' ? 'Array' : null);
    if (!g || d.fsSize === null || d.fsUsed === null) continue;
    const e = m.get(g) ?? { size: 0, used: 0 };
    e.size += d.fsSize;
    e.used += d.fsUsed;
    m.set(g, e);
  }
  const out = [...m.entries()].map(([name, v]) => ({ name, ...v, pct: v.size ? (v.used / v.size) * 100 : null }));
  return out.sort((a, b) => (a.name === 'Array' ? -1 : b.name === 'Array' ? 1 : a.name.localeCompare(b.name)));
}

// ---------- Events ----------
/** Raw log message → readable text: strip timestamps, level prefixes and trailing JSON. */
export function plainText(msg: string): string {
  let s = msg.trim();
  s = s.replace(/^\[?\d{4}-\d{2}-\d{2}[T ][\d:.,]+(Z|[+-]\d{2}:?\d{2})?\]?\s*/, '');
  s = s.replace(/^\[?(\d{2}:\d{2}:\d{2}(\.\d+)?)\]?\s*/, '');
  s = s.replace(/^(\[(trace|debug|info|warn|warning|error|err|fatal|crit|critical)\]\s*)+/i, '');
  s = s.replace(/^(trace|debug|info|warn|warning|error|err|fatal|crit|critical)[:\s|-]+/i, '');
  s = s.replace(/^\[[^\]]{1,32}\]:?\s*/, (m) => (m.length < 34 ? '' : m));
  s = s.replace(/\s*\{".*\}\s*$/, '');
  s = s.replace(/^Notice \[[^\]]+\] - /, '');
  s = s.replace(/^\d{4}\/\d{2}\/\d{2} [\d:]+ \[\w+\] \d+#\d+: (\*\d+ )?/, '');
  s = translate(s.trim());
  const out = s || msg;
  return out.length > 160 ? `${out.slice(0, 157)} …` : out;
}

/**
 * Rephrase common raw log messages as short plain-language sentences (translated via t()).
 * Optional parts are passed as pre-formatted placeholders that are empty when the detail is missing.
 */
const opt = (cond: string | undefined, en: string, vars: Record<string, string>) => (cond ? t(en, vars) : '');
const RULES: [RegExp, (m: RegExpExecArray) => string][] = [
  [
    /open\(\) "([^"]+)" failed \(2: No such file or directory\)(?:.*?client: ([^,\s]+))?(?:.*?server: ([^,\s]+))?(?:.*?request: "\w+ ([^ "]+))?/,
    (m) => t('File not found: {path}{server}{client}', { path: m[4] ?? m[1], server: opt(m[3], ' on {server}', { server: m[3] }), client: opt(m[2], ' (request from {client})', { client: m[2] }) }),
  ],
  [
    /connect\(\) failed \(111: Connection refused\) while connecting to upstream(?:.*?server: ([^,\s]+))?(?:.*?upstream: "([^"]+)")?/,
    (m) => t('Proxy target refused the connection{server}{upstream}', { server: opt(m[1], ': {server}', { server: m[1] }), upstream: m[2] ? ` → ${m[2].replace(/^\w+:\/\//, '')}` : '' }),
  ],
  [/upstream timed out.*?(?:server: ([^,\s]+))?/, (m) => t('Proxy target did not respond in time{server}', { server: opt(m[1], ': {server}', { server: m[1] }) })],
  [/no live upstreams.*?(?:server: ([^,\s]+))?/, (m) => t('No reachable proxy target{server}', { server: opt(m[1], ': {server}', { server: m[1] }) })],
  [/Failed password for (invalid user )?(\S+) from (\S+)/, (m) => t(m[1] ? 'Login failed: {user} from {ip} (unknown user)' : 'Login failed: {user} from {ip}', { user: m[2], ip: m[3] })],
  [/Invalid user (\S+) from (\S+)/, (m) => t('Unknown user {user} from {ip}', { user: m[1], ip: m[2] })],
  [/Accepted (publickey|password|keyboard-interactive\S*) for (\S+) from (\S+)/, (m) => t(m[1] === 'publickey' ? 'Login: {user} from {ip} (key)' : 'Login: {user} from {ip} (password)', { user: m[2], ip: m[3] })],
  [/authentication failure.*?rhost=(\S+)(?:.*?user=(\S+))?/, (m) => t('Login failed{user} from {ip}', { user: opt(m[2], ': {user}', { user: m[2] }), ip: m[1] })],
  [/Out of memory: Killed process \d+ \(([^)]+)\)/, (m) => t('Out of memory: process {name} killed', { name: m[1] })],
  [/Parity-?Check started/i, () => t('Parity check started')],
  [/Parity-?Check (finished|completed)(.*)/i, (m) => t('Parity check finished{detail}', { detail: m[2] ? ` ${m[2].trim()}` : '' })],
  [/I\/O error.*?dev (\w+)/, (m) => t('I/O error on {dev}', { dev: m[1] })],
  [/segfault at/, () => t('Program crash (segmentation fault)')],
];
function translate(s: string): string {
  for (const [re, fn] of RULES) {
    const m = re.exec(s);
    if (m) return fn(m);
  }
  return s;
}

export function logToEvent(r: LogRow): EventItem & { count: number; id: string } {
  return {
    id: `log:${r.id}`,
    ts: r.lastTs ?? r.ts,
    kind: r.source === 'docker' && r.category === 'docker' ? 'docker' : 'log',
    level: r.severity >= 4 ? 'crit' : r.severity >= 3 ? 'crit' : r.severity >= 2 ? 'warn' : 'info',
    title: plainText(r.message),
    detail: `${r.app ?? r.source} · ${r.category}`,
    logId: r.id,
    container: r.source === 'docker' ? r.app ?? undefined : undefined,
    category: r.category,
    count: r.count,
  };
}

/** Source as a monospace prefix */
export function eventSource(e: EventItem): string {
  if (e.container) return e.container;
  if (e.kind === 'log' && e.detail) return e.detail.split(' · ')[0];
  return { docker: 'docker', security: 'security', alert: 'alert', 'alert-resolved': 'alert', anomaly: 'anomaly' }[e.kind] ?? e.kind;
}

// ---------- Cron: next run ----------
function field(spec: string, min: number, max: number): Set<number> | null {
  if (spec === '*') return null;
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const [range, stepS] = part.split('/');
    const step = stepS ? Number(stepS) : 1;
    let lo = min, hi = max;
    if (range !== '*') {
      const [a, b] = range.split('-');
      lo = Number(a);
      hi = b !== undefined ? Number(b) : stepS ? max : lo;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(step) || step <= 0) return new Set();
    for (let v = lo; v <= hi; v += step) out.add(v === 7 && max === 7 ? 0 : v);
  }
  return out;
}

/**
 * Next occurrence of a cron expression (5 fields, local time).
 * `domMax` mirrors an extra condition in the command (e.g. `[[ $(date +%e) -le 7 ]]` = first week).
 */
export function cronNext(expr: string, from = Date.now(), domMax?: number): number | null {
  const p = expr.trim().split(/\s+/);
  if (p.length < 5) return null;
  const mi = field(p[0], 0, 59), ho = field(p[1], 0, 23), dom = field(p[2], 1, 31), mon = field(p[3], 1, 12), dow = field(p[4], 0, 7);
  const domStar = p[2] === '*', dowStar = p[4] === '*';
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() + 1);
  const limit = from + 400 * 86400e3;
  while (d.getTime() < limit) {
    if (mon && !mon.has(d.getMonth() + 1)) {
      d.setMonth(d.getMonth() + 1, 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    const domOk = !dom || dom.has(d.getDate());
    const dowOk = !dow || dow.has(d.getDay());
    const dayOk = (domStar || dowStar ? domOk && dowOk : domOk || dowOk) && (domMax === undefined || d.getDate() <= domMax);
    if (!dayOk) {
      d.setDate(d.getDate() + 1);
      d.setHours(0, 0, 0, 0);
      continue;
    }
    if (ho && !ho.has(d.getHours())) {
      d.setHours(d.getHours() + 1, 0, 0, 0);
      continue;
    }
    if (mi && !mi.has(d.getMinutes())) {
      d.setMinutes(d.getMinutes() + 1, 0, 0);
      continue;
    }
    return d.getTime();
  }
  return null;
}

const WD: Record<string, number> = { so: 0, mo: 1, di: 2, mi: 3, do: 4, fr: 5, sa: 6, sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
/** Text such as "Sun 04:00 (…)" or "So 04:00 (…)" → next occurrence; null if it cannot be parsed. */
export function weeklyNext(text: string, from = Date.now()): number | null {
  const m = /^(\w{2,3})\.?\s+(\d{1,2}):(\d{2})/i.exec(text.trim());
  if (!m) return null;
  const wd = WD[m[1].toLowerCase()];
  if (wd === undefined) return null;
  return cronNext(`${Number(m[3])} ${Number(m[2])} * * ${wd}`, from);
}
