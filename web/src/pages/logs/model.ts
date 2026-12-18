// Log Center: categories, severities, search syntax, filters ↔ URL (DESIGN §7.9).
import type { LogRow } from '@/shell/types';
import { t } from '@/i18n';

export const SEVS = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const;
export type Sev = (typeof SEVS)[number];
export const sevIndex = (s: string) => SEVS.indexOf(s.toUpperCase() as Sev);

/** Category ids are identifiers; only the labels (English source text, translated via catLabel) are shown. */
export const CATS: { key: string; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'kernel', label: 'Kernel' },
  { key: 'docker', label: 'Docker' },
  { key: 'network', label: 'Network' },
  { key: 'auth', label: 'Authentication' },
  { key: 'ssh', label: 'SSH' },
  { key: 'firewall', label: 'Firewall' },
  { key: 'application', label: 'Application' },
  { key: 'unraid', label: 'Unraid' },
  { key: 'hardware', label: 'Hardware' },
];
export const catLabel = (k: string) => {
  const c = CATS.find((x) => x.key === k);
  return c ? t(c.label) : k;
};
/** Quick filter "Errors & warnings" (across all categories). */
export const ISSUES = 'issues';

export type TimeRange = '1h' | '6h' | '24h' | '7d' | '30d';
/** Time range options; call at render time so the labels follow the active language. */
export const timeOptions = (): { value: TimeRange; label: string }[] => [
  { value: '1h', label: t('Last hour') },
  { value: '6h', label: t('Last 6 h') },
  { value: '24h', label: t('Last 24 h') },
  { value: '7d', label: t('Last 7 days') },
  { value: '30d', label: t('Last 30 days') },
];
export const TIME_MS: Record<TimeRange, number> = { '1h': 3600e3, '6h': 6 * 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };

export interface Filters {
  cat: string | null;
  sev: Sev[];
  q: string;
  range: TimeRange;
  from: number | null;
  to: number | null;
  app: string | null;
  source: string | null;
  anomaly: boolean;
  group: boolean;
  live: boolean;
}

export function readFilters(p: URLSearchParams): Filters {
  const range = p.get('range') as TimeRange;
  return {
    cat: p.get('cat') || null,
    sev: (p.get('sev') ?? '').split(',').map((s) => s.toUpperCase()).filter((s): s is Sev => (SEVS as readonly string[]).includes(s)),
    q: p.get('q') ?? '',
    range: range && range in TIME_MS ? range : '24h',
    from: Number(p.get('from')) || null,
    to: Number(p.get('to')) || null,
    app: p.get('app') || null,
    source: p.get('source') || null,
    anomaly: p.get('anomaly') === '1',
    group: p.get('group') !== '0',
    live: p.get('live') !== '0',
  };
}

// ---------- Search syntax ----------
export interface ParsedQuery {
  /** positive words (sent to the server, FTS) */
  terms: string[];
  phrases: string[];
  excludes: string[];
  app: string | null;
  cat: string | null;
  /** from "level:>=warning" or "level:error" */
  sevs: Sev[] | null;
}

/**
 * `source:sshd`, `cat:docker`, `level:>=warning`, `"exact phrase"`, `-exclude`.
 * Aliases: `app:`, `category:`, `sev:`, `severity:` and the German keywords `quelle:`, `kat:`, `kategorie:`, `stufe:`.
 */
export function parseQuery(q: string): ParsedQuery {
  const out: ParsedQuery = { terms: [], phrases: [], excludes: [], app: null, cat: null, sevs: null };
  const re = /(-?)"([^"]*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) {
    if (m[2] !== undefined) {
      const ph = m[2].trim();
      if (!ph) continue;
      if (m[1]) out.excludes.push(ph.toLowerCase());
      else {
        out.phrases.push(ph.toLowerCase());
        out.terms.push(...ph.split(/\s+/));
      }
      continue;
    }
    const w = m[3];
    const kv = /^(source|app|quelle|cat|category|kat|kategorie|level|severity|sev|stufe):(.+)$/i.exec(w);
    if (kv) {
      const k = kv[1].toLowerCase(), v = kv[2];
      if (k === 'quelle' || k === 'source' || k === 'app') out.app = v;
      else if (k === 'cat' || k === 'category' || k === 'kat' || k === 'kategorie') {
        const lv = v.toLowerCase();
        out.cat = CATS.find((c) => c.key === lv || c.label.toLowerCase() === lv || t(c.label).toLowerCase() === lv)?.key ?? lv;
      }
      else {
        const s = /^(>=|>|<=|<)?(\w+)$/.exec(v);
        const i = s ? sevIndex(s[2]) : -1;
        if (s && i >= 0) {
          const op = s[1] ?? '';
          out.sevs = SEVS.filter((_, j) => (op === '>=' ? j >= i : op === '>' ? j > i : op === '<=' ? j <= i : op === '<' ? j < i : j === i));
        }
      }
      continue;
    }
    if (w.startsWith('-') && w.length > 1) out.excludes.push(w.slice(1).toLowerCase());
    else out.terms.push(w);
  }
  return out;
}

/** Effective server parameters from filters + search syntax. */
export interface Effective {
  cats: string[] | null;
  sevs: Sev[] | null;
  q: string;
  app: string | null;
  source: string | null;
  from: number | null;
  to: number | null;
  anomaly: boolean;
  firewall: boolean;
  parsed: ParsedQuery;
}

export function effective(fl: Filters, now: number): Effective {
  const parsed = parseQuery(fl.q);
  const cat = parsed.cat ?? (fl.cat && fl.cat !== ISSUES ? fl.cat : null);
  let sevs: Sev[] | null = fl.sev.length ? [...fl.sev] : null;
  if (fl.cat === ISSUES) sevs = (sevs ?? [...SEVS]).filter((s) => sevIndex(s) >= 2);
  if (parsed.sevs) sevs = (sevs ?? [...SEVS]).filter((s) => parsed.sevs!.includes(s));
  return {
    cats: cat ? [cat] : null,
    sevs,
    q: parsed.terms.join(' '),
    app: parsed.app ?? fl.app,
    source: fl.source,
    from: fl.from ?? now - TIME_MS[fl.range],
    to: fl.to,
    anomaly: fl.anomaly,
    firewall: cat === 'firewall',
    parsed,
  };
}

export function queryString(e: Effective, extra: Record<string, string | number | undefined> = {}): string {
  const p = new URLSearchParams();
  if (e.q) p.set('q', e.q);
  if (e.cats) p.set('cat', e.cats.join(','));
  if (e.sevs) p.set('sev', e.sevs.length ? e.sevs.join(',') : 'NONE');
  if (e.from) p.set('from', String(Math.floor(e.from)));
  if (e.to) p.set('to', String(Math.floor(e.to)));
  if (e.app) p.set('app', e.app);
  if (e.source) p.set('source', e.source);
  if (e.anomaly) p.set('anomaly', '1');
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) p.set(k, String(v));
  return p.toString();
}

/** Similarity: strip numbers, IPs, hex ids and PIDs (same as the server-side grouping). */
export function normalize(r: Pick<LogRow, 'message' | 'app' | 'source'>): string {
  const m = r.message
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '#ip')
    .replace(/\b[0-9a-f]{8,}\b/gi, '#h')
    .replace(/\d+/g, '#');
  return `${r.app ?? r.source}|${m}`;
}

/** Client-side check (live rows and fine filters the server does not know about). */
export function rowMatches(r: LogRow, e: Effective, hidden: Set<string>): boolean {
  if (e.cats && !e.cats.includes(r.category)) return false;
  if (e.sevs && !e.sevs.includes(r.sev)) return false;
  if (e.app && r.app !== e.app) return false;
  if (e.source && r.source !== e.source) return false;
  if (e.anomaly && !r.anomaly) return false;
  if (e.to && r.ts > e.to) return false;
  const text = `${r.message} ${r.app ?? ''}`.toLowerCase();
  for (const t of e.parsed.terms) if (!text.includes(t.toLowerCase())) return false;
  for (const ph of e.parsed.phrases) if (!text.includes(ph)) return false;
  for (const x of e.parsed.excludes) if (text.includes(x)) return false;
  if (hidden.size && hidden.has(normalize(r))) return false;
  return true;
}

/** Fine filters on server results (phrases, exclusions, hidden patterns). */
export function postFilter(r: LogRow, e: Effective, hidden: Set<string>): boolean {
  const text = `${r.message} ${r.app ?? ''}`.toLowerCase();
  for (const ph of e.parsed.phrases) if (!text.includes(ph)) return false;
  for (const x of e.parsed.excludes) if (text.includes(x)) return false;
  if (hidden.size && hidden.has(normalize(r))) return false;
  return true;
}

export const SEV_COLOR: Record<Sev, string> = {
  DEBUG: 'var(--cc-off)',
  INFO: 'var(--cc-info)',
  WARNING: 'var(--cc-warn)',
  ERROR: 'var(--cc-crit)',
  CRITICAL: 'var(--cc-crit)',
};
