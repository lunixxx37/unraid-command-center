// Logs / Log Center (DESIGN §7.9): categories, full-text search (FTS on the server), filters in the URL, history by severity,
// virtualised live stream that freezes while scrolling, grouping ×n, detail drawer, export.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowUp, Download, EyeOff, SlidersHorizontal } from 'lucide-react';
import { Button, Chip, EmptyState, ErrorState, PageHeader, Panel, SearchInput, Skeleton, Tip, Toggle, Unavailable, Drawer } from '@/components/ui';
import { api } from '@/lib/api';
import { useApi, useDebounced, useMedia } from '@/lib/hooks';
import { setLogFilter, useLiveMeta, useStream } from '@/lib/live';
import * as f from '@/lib/format';
import { t, tn, useLocale } from '@/i18n';
import type { LogRow } from '@/shell/types';
import { LogItem } from './logs/LogItem';
import { LogDrawer } from './logs/LogDrawer';
import { Histogram, type Bucket } from './logs/Histogram';
import { CATS, catLabel, effective, ISSUES, normalize, postFilter, queryString, readFilters, rowMatches, SEVS, sevIndex, TIME_MS, timeOptions, type Effective, type Filters, type Sev, type TimeRange } from './logs/model';

type Item = LogRow & { k: string };
interface Stats { byCat: { category: string; severity: number; n: number }[]; byApp: { app: string; n: number }[]; timeline: Bucket[] }
interface Resp { rows: LogRow[]; firewall?: { state: string; reason?: string } }

const PAGE = 200;
const MAX_ROWS = 5000;

function rootPx() {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export default function Logs() {
  const [params, setParams] = useSearchParams();
  const fl = readFilters(params);
  const set = useCallback(
    (patch: Record<string, string | null>, replace = true) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          for (const [k, v] of Object.entries(patch)) v === null || v === '' ? n.delete(k) : n.set(k, v);
          return n;
        },
        { replace },
      ),
    [setParams],
  );
  const mobile = useMedia('(max-width: 639px)');
  const wideNav = useMedia('(min-width: 1024px)');

  // Search field: type locally, write to the URL debounced
  const [qInput, setQInput] = useState(fl.q);
  const qDeb = useDebounced(qInput, 300);
  useEffect(() => {
    if (qDeb !== fl.q) set({ q: qDeb || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qDeb]);
  useEffect(() => {
    setQInput(fl.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('q')]);

  // "Hide similar": patterns of this session
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [reloadTick, setReloadTick] = useState(0);
  const anchor = useMemo(() => Date.now(), [fl.range, fl.from, fl.to, reloadTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const locale = useLocale();
  const eff = useMemo(() => effective(fl, anchor), [params.toString(), anchor, locale]); // eslint-disable-line react-hooks/exhaustive-deps
  const qs = queryString(eff);
  const noSev = !!eff.sevs && eff.sevs.length === 0;

  // ---------- Statistics (categories, history, sources) ----------
  const statsRange: TimeRange = fl.from ? ((Object.keys(TIME_MS) as TimeRange[]).find((r) => anchor - TIME_MS[r] <= fl.from!) ?? '30d') : fl.range;
  const stats = useApi<Stats>(`/logs/stats?range=${statsRange}`, { refreshMs: 60000 });
  const catCounts = useMemo(() => {
    const m: Record<string, { n: number; warn: boolean; crit: boolean }> = {};
    let all = 0, issues = 0, issuesCrit = false;
    for (const r of stats.data?.byCat ?? []) {
      const c = (m[r.category] ??= { n: 0, warn: false, crit: false });
      c.n += r.n;
      all += r.n;
      if (r.severity >= 3) c.crit = true;
      else if (r.severity === 2) c.warn = true;
      if (r.severity >= 2) issues += r.n;
      if (r.severity >= 3) issuesCrit = true;
    }
    return { m, all, issues, issuesCrit };
  }, [stats.data]);

  // ---------- Load entries (paged, newest first) ----------
  const [rows, setRows] = useState<Item[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [firewallQ, setFirewallQ] = useState<{ state: string; reason?: string } | null>(null);
  const cursor = useRef<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const autoLoads = useRef(0);
  const effRef = useRef<Effective>(eff);
  effRef.current = eff;
  const hiddenRef = useRef(hidden);
  hiddenRef.current = hidden;

  const toItems = (list: LogRow[]): Item[] => list.filter((r) => postFilter(r, effRef.current, hiddenRef.current)).map((r) => ({ ...r, k: String(r.id) }));

  useEffect(() => {
    let live = true;
    setStatus('loading');
    setError(null);
    setRows([]);
    setPending([]);
    cursor.current = null;
    autoLoads.current = 0;
    if (noSev) {
      setStatus('ready');
      setHasMore(false);
      return;
    }
    api
      .get<Resp>(`/logs?${qs}&limit=${PAGE}`)
      .then((r) => {
        if (!live) return;
        setRows(toItems(r.rows));
        cursor.current = r.rows.length ? r.rows[r.rows.length - 1].id : null;
        setHasMore(r.rows.length === PAGE);
        setFirewallQ(r.firewall ?? null);
        setStatus('ready');
      })
      .catch((e) => {
        if (!live) return;
        setError(e.message);
        setStatus('error');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, reloadTick]);

  // apply hidden patterns immediately
  useEffect(() => {
    if (hidden.size) setRows((rs) => rs.filter((r) => !hidden.has(normalize(r))));
  }, [hidden]);

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore || cursor.current === null || rows.length >= MAX_ROWS * 2) return;
    setLoadingMore(true);
    api
      .get<Resp>(`/logs?${qs}&limit=${PAGE}&before=${cursor.current}`)
      .then((r) => {
        setRows((rs) => {
          const seen = new Set(rs.map((x) => x.id));
          return [...rs, ...toItems(r.rows).filter((x) => !seen.has(x.id))].slice(0, MAX_ROWS * 2);
        });
        cursor.current = r.rows.length ? r.rows[r.rows.length - 1].id : cursor.current;
        setHasMore(r.rows.length === PAGE);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingMore(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, hasMore, loadingMore, rows.length]);

  // fine filters have almost emptied a page → keep loading automatically (bounded)
  useEffect(() => {
    if (status === 'ready' && hasMore && !loadingMore && rows.length < 40 && autoLoads.current < 10) {
      autoLoads.current++;
      loadMore();
    }
  }, [status, hasMore, loadingMore, rows.length, loadMore]);

  // ---------- Live ----------
  const liveOn = fl.live && !fl.to && !eff.firewall && !noSev;
  const conn = useLiveMeta((s) => s.state);
  useEffect(() => {
    if (!liveOn) return;
    const longest = [...eff.parsed.terms].sort((a, b) => b.length - a.length)[0];
    setLogFilter({ cats: eff.cats, minSev: eff.sevs ? Math.min(...eff.sevs.map(sevIndex)) : 0, q: longest ?? null });
    return () => setLogFilter(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveOn, qs]);

  const incoming = useRef<LogRow[]>([]);
  useStream<LogRow>(liveOn ? 'logs' : 'logs.off', (r) => {
    incoming.current.push(r);
  });
  const [pending, setPending] = useState<Item[]>([]);
  const [pinned, setPinned] = useState<{ r: Item; until: number }[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const atTop = useRef(true);
  const groupRef = useRef(fl.group);
  groupRef.current = fl.group;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  useEffect(() => {
    if (!liveOn) return;
    incoming.current = [];
    const id = setInterval(() => {
      const batch = incoming.current.splice(0);
      if (!batch.length) return;
      const e = effRef.current;
      const ok = batch.filter((r) => rowMatches(r, e, hiddenRef.current));
      if (!ok.length) return;
      // group updates (same id, counter increases) in place; everything else is new
      const known = new Set([...rowsRef.current.map((x) => x.k), ...pendingRef.current.map((x) => x.k)]);
      const updates = new Map<string, LogRow>();
      const add: Item[] = [];
      for (const r of ok) {
        const k = String(r.id);
        if (known.has(k) && groupRef.current) updates.set(k, r);
        else if (known.has(k)) add.push({ ...r, count: 1, k: `${r.id}:${r.count}` });
        else {
          add.push({ ...r, k });
          known.add(k);
        }
      }
      const patch = (list: Item[]) => (updates.size ? list.map((x) => (updates.has(x.k) ? { ...x, count: updates.get(x.k)!.count, lastTs: updates.get(x.k)!.lastTs } : x)) : list);
      const newest = add.reverse();
      if (atTop.current) {
        setRows((rs) => [...newest, ...patch(rs)].slice(0, MAX_ROWS));
        if (newest.length && newest.length <= 5) {
          setFresh(new Set(newest.map((x) => x.k)));
          setTimeout(() => setFresh(new Set()), 800);
        }
      } else {
        if (updates.size) {
          setRows((rs) => patch(rs));
          setPending((p) => patch(p));
        }
        if (newest.length) setPending((p) => [...newest, ...p].slice(0, MAX_ROWS));
        const crit = newest.filter((x) => x.sev === 'CRITICAL');
        if (crit.length) setPinned((p) => [...crit.map((r) => ({ r, until: Date.now() + 10000 })), ...p].slice(0, 3));
      }
    }, 500);
    return () => clearInterval(id);
  }, [liveOn]);

  // unpin CRITICAL rows after 10 s
  useEffect(() => {
    if (!pinned.length) return;
    const timer = setTimeout(() => setPinned((p) => p.filter((x) => x.until > Date.now())), 1000);
    return () => clearTimeout(timer);
  }, [pinned]);

  // ---------- List ----------
  const scroll = useRef<HTMLDivElement>(null);
  const rowPx = (mobile ? 3.75 : 1.625) * rootPx();
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => scroll.current, estimateSize: () => rowPx, overscan: 10 });
  useEffect(() => v.measure(), [rowPx]); // eslint-disable-line react-hooks/exhaustive-deps
  const vItems = v.getVirtualItems();
  useEffect(() => {
    const last = vItems[vItems.length - 1];
    if (last && last.index >= rows.length - 15) loadMore();
  }, [vItems, rows.length, loadMore]);

  const mergePending = useCallback(() => {
    setRows((rs) => {
      const seen = new Set(rs.map((x) => x.k));
      return [...pending.filter((p) => !seen.has(p.k)), ...rs].slice(0, MAX_ROWS);
    });
    setPending([]);
    setPinned([]);
  }, [pending]);
  const onScroll = () => {
    const top = (scroll.current?.scrollTop ?? 0) < 4;
    atTop.current = top;
    if (top && pending.length) mergePending();
  };
  const toTop = () => {
    scroll.current?.scrollTo({ top: 0 });
    atTop.current = true;
    mergePending();
  };

  // ---------- Selection, keyboard ----------
  const selId = Number(params.get('id')) || null;
  const [cursorIdx, setCursorIdx] = useState(-1);
  const openRow = useCallback((id: number) => set({ id: String(id) }, false), [set]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const k = e.key;
      if (k === 'j' || k === 'ArrowDown') {
        e.preventDefault();
        setCursorIdx((i) => {
          const n = Math.min(rows.length - 1, i + 1);
          v.scrollToIndex(n);
          return n;
        });
      } else if (k === 'k' || k === 'ArrowUp') {
        e.preventDefault();
        setCursorIdx((i) => {
          const n = Math.max(0, i - 1);
          v.scrollToIndex(n);
          return n;
        });
      } else if (k === 'Enter' && cursorIdx >= 0 && rows[cursorIdx]) openRow(rows[cursorIdx].id);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [rows, cursorIdx, openRow, v]);

  // ---------- Actions from the drawer ----------
  const onlySource = (r: LogRow) => set({ app: r.app ?? null, source: r.app ? null : r.source, id: null });
  const hideSimilar = (r: LogRow) => {
    setHidden((h) => new Set([...h, normalize(r)]));
    set({ id: null });
  };
  const resetAll = () => {
    setHidden(new Set());
    setQInput('');
    setParams(new URLSearchParams(), { replace: true });
  };

  const toggleSev = (s: Sev) => {
    const cur = new Set(fl.sev);
    cur.has(s) ? cur.delete(s) : cur.add(s);
    set({ sev: cur.size ? SEVS.filter((x) => cur.has(x)).join(',') : null });
  };

  // ---------- Building blocks ----------
  const catNav = (
    <CategoryList
      active={fl.cat}
      counts={catCounts}
      loading={stats.initial}
      firewallNa={firewallQ?.state === 'unavailable' || !firewallQ}
      onSelect={(c) => set({ cat: c, id: null })}
    />
  );
  const sevChips = (
    <div className="flex flex-none items-center gap-1">
      {SEVS.map((s) => (
        <Chip key={s} active={fl.sev.includes(s)} onClick={() => toggleSev(s)}>
          <span className="font-mono text-2xs">{s}</span>
        </Chip>
      ))}
    </div>
  );
  const timeSelect = (
    <select
      className="cc-input w-auto flex-none"
      aria-label={t('Time range')}
      value={fl.from ? '' : fl.range}
      onChange={(e) => set({ range: e.target.value === '24h' ? null : e.target.value, from: null, to: null })}
    >
      {fl.from && <option value="">{t('Custom range')}</option>}
      {timeOptions().map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
  const appSelect = (
    <select className="cc-input w-auto max-w-[12rem] flex-none" aria-label={t('Source')} value={fl.app ?? ''} onChange={(e) => set({ app: e.target.value || null, source: null })}>
      <option value="">{t('All sources')}</option>
      {fl.app && !(stats.data?.byApp ?? []).some((a) => a.app === fl.app) && <option value={fl.app}>{fl.app}</option>}
      {(stats.data?.byApp ?? []).map((a) => (
        <option key={a.app} value={a.app}>
          {a.app} ({f.count(a.n)})
        </option>
      ))}
    </select>
  );
  const toggles = (
    <div className="flex flex-none items-center gap-4">
      <Tip content={fl.to ? t('Not available for a fixed time range') : t('New entries appear at the top (press P to pause all live data)')}>
        <span className="inline-flex items-center gap-2">
          {liveOn && conn === 'open' && <span className="cc-live" aria-hidden />}
          <Toggle checked={fl.live && !fl.to} disabled={!!fl.to} onChange={(x) => set({ live: x ? null : '0' })} label="Live" />
        </span>
      </Tip>
      <Toggle checked={fl.group} onChange={(x) => set({ group: x ? null : '0' })} label={t('Group')} />
    </div>
  );
  const exportMenu = <ExportMenu eff={eff} />;

  const activeChips = (
    <ActiveChips
      fl={fl}
      eff={eff}
      hidden={hidden.size}
      onClear={(k) => {
        if (k === 'hidden') setHidden(new Set());
        else if (k === 'time') set({ from: null, to: null });
        else if (k === 'q') {
          setQInput('');
          set({ q: null });
        } else set({ [k]: null });
      }}
    />
  );

  const [sheet, setSheet] = useState(false);
  const xMax = anchor;
  const xMin = anchor - TIME_MS[statsRange];
  const sel = fl.from ? { from: fl.from, to: fl.to ?? anchor } : null;

  const stream = (
    <Panel
      title={t('Entries')}
      meta={status === 'ready' && !eff.firewall ? `${t('{n} loaded', { n: `${f.count(rows.length)}${hasMore ? '+' : ''}` })}${fl.group ? ` · ${t('grouped')}` : ''}` : undefined}
      live={liveOn}
      flush
      className="min-h-0 flex-1"
      bodyClassName="relative flex min-h-0 flex-col"
      actions={
        pending.length > 0 ? (
          <Button size="sm" variant="primary" icon={<ArrowUp />} onClick={toTop}>
            {tn(pending.length, '{n} new entry', '{n} new entries', { n: f.count(pending.length) })}
          </Button>
        ) : undefined
      }
    >
      {pinned.length > 0 && (
        <div className="border-b border-line-2">
          {pinned.map(({ r }) => (
            <div key={`pin-${r.k}`} style={{ height: rowPx }}>
              <LogItem r={r} terms={eff.parsed.terms} mobile={mobile} onClick={() => openRow(r.id)} />
            </div>
          ))}
        </div>
      )}
      {eff.firewall ? (
        <div className="p-4">
          <Unavailable
            title={t('No firewall logs')}
            reason={firewallQ?.reason ?? t('Unraid does not log packet filter events. The category stays visible to make clear that nothing is monitored here.')}
            instead={<Link className="cc-link" to="/security">{t('Failed logins and scanners are listed under Security')}</Link>}
          />
        </div>
      ) : status === 'error' ? (
        <div className="p-4">
          <ErrorState title={t('Logs unavailable')} reason={t('The log database did not respond.')} detail={error} onRetry={() => setReloadTick((n) => n + 1)} />
        </div>
      ) : status === 'loading' ? (
        <div className="p-4">
          <Skeleton lines={12} />
        </div>
      ) : rows.length === 0 ? (
        loadingMore ? (
          <div className="p-4">
            <Skeleton lines={6} />
          </div>
        ) : liveOn && !fl.q && !fl.cat && !fl.sev.length && !fl.app && !fl.source && !fl.anomaly ? (
          <EmptyState title={t('Waiting for new entries …')} condition={t('There are no entries in the selected time range.')} />
        ) : (
          <EmptyState title={t('No entries match this filter')} condition={noSev ? t('The selected severities exclude each other.') : fl.q ? t('Search “{q}”', { q: fl.q }) : undefined} onReset={resetAll} />
        )
      ) : (
        <div ref={scroll} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" role="grid" aria-label={t('Log entries')} aria-rowcount={rows.length}>
          <div style={{ height: v.getTotalSize(), position: 'relative' }}>
            {vItems.map((vi) => {
              const r = rows[vi.index];
              return (
                <div key={r.k} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: vi.size, transform: `translateY(${vi.start}px)` }}>
                  <LogItem r={r} terms={eff.parsed.terms} selected={r.id === selId || vi.index === cursorIdx} isNew={fresh.has(r.k)} mobile={mobile} onClick={() => openRow(r.id)} />
                </div>
              );
            })}
          </div>
          {(loadingMore || hasMore) && rows.length < MAX_ROWS * 2 && (
            <div className="px-4 py-2" aria-live="polite">
              <span className="sr-only">{t('Loading older entries …')}</span>
              <Skeleton lines={3} />
            </div>
          )}
          {!hasMore && rows.length > 0 && <p className="px-4 py-3 text-center text-xs text-fg-3">{t('End of the selected time range')}</p>}
          {hasMore && rows.length >= MAX_ROWS * 2 && <p className="px-4 py-3 text-center text-xs text-fg-3">{t('More than {n} lines · use the export for more entries', { n: f.count(MAX_ROWS * 2) })}</p>}
        </div>
      )}
    </Panel>
  );

  const histogram = (
    <Panel
      title={t('History')}
      meta={stats.data ? `${tn(catCounts.all, '{n} entry', '{n} entries', { n: f.count(catCounts.all) })} · ${timeOptions().find((o) => o.value === statsRange)?.label}` : undefined}
      actions={<SevLegend />}
      bodyClassName="pt-1 pb-2"
    >
      {stats.error ? (
        <ErrorState title={t('Statistics unavailable')} detail={stats.error.message} onRetry={stats.reload} />
      ) : stats.initial ? (
        <Skeleton className="w-full" style={{ height: mobile ? '2.5rem' : '5rem' }} />
      ) : (
        <Histogram timeline={stats.data?.timeline ?? []} xMin={xMin} xMax={xMax} sel={sel} height={mobile ? '2.5rem' : '5rem'} onSelect={(a, b) => set({ from: String(Math.floor(a)), to: b >= Date.now() - 60e3 ? null : String(Math.ceil(b)), id: null })} />
      )}
    </Panel>
  );

  return (
    <>
      <PageHeader title="Logs" sub={stats.data ? `${tn(catCounts.all, '{n} entry', '{n} entries', { n: f.count(catCounts.all) })} · ${tn(catCounts.issues, '{n} error or warning', '{n} errors and warnings', { n: f.count(catCounts.issues) })}` : 'Log Center'} />
      <div className="cc-page-enter flex flex-col gap-[var(--cc-gap)] md:grid md:grid-cols-[12.5rem_minmax(0,1fr)]">
        {wideNav && (
          <div className="flex flex-col gap-[var(--cc-gap)]">
            <Panel title={t('Categories')} flush>
              {catNav}
            </Panel>
            <Panel title={t('Top sources')}>
              {stats.data?.byApp.length ? (
                <SourceList items={stats.data.byApp.slice(0, 10)} active={fl.app} onSelect={(app) => set({ app: app === fl.app ? null : app, source: null })} />
              ) : stats.initial ? (
                <Skeleton lines={5} />
              ) : (
                <span className="text-sm text-fg-3">{t('none')}</span>
              )}
            </Panel>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-[var(--cc-gap)]" style={{ height: mobile ? 'calc(100dvh - 11rem)' : 'max(34rem, calc(100dvh - var(--cc-statusbar-h) - var(--cc-pagehead-h) - 3rem))' }}>
          {!wideNav && !mobile && <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">{<CategoryChips active={fl.cat} counts={catCounts} onSelect={(c) => set({ cat: c, id: null })} />}</div>}
          {mobile ? (
            <div className="flex items-center gap-2">
              <SearchInput value={qInput} onChange={setQInput} placeholder={t('Full text …')} pageSearch className="min-w-0 flex-1" />
              <Button icon={<SlidersHorizontal />} onClick={() => setSheet(true)} aria-label={t('Filter')}>
                {t('Filter')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <SearchInput value={qInput} onChange={setQInput} placeholder={t('Full text … e.g. source:sshd level:>=warning')} pageSearch className="min-w-[16rem] flex-1" />
              {sevChips}
              {timeSelect}
              {appSelect}
              <Chip active={fl.anomaly} onClick={() => set({ anomaly: fl.anomaly ? null : '1' })} title={t('Only entries with an unusual rate')}>
                {t('Unusual')}
              </Chip>
              {toggles}
              {exportMenu}
            </div>
          )}
          {activeChips}
          {histogram}
          {stream}
        </div>
      </div>

      {mobile && sheet && (
        <Drawer open onClose={() => setSheet(false)} title={t('Filter')}>
          <div className="flex flex-col gap-4">
            <div>
              <span className="label-micro mb-2 block">{t('Category')}</span>
              <div className="flex flex-wrap gap-1.5">
                <CategoryChips active={fl.cat} counts={catCounts} onSelect={(c) => set({ cat: c })} />
              </div>
            </div>
            <div>
              <span className="label-micro mb-2 block">{t('Severity')}</span>
              <div className="flex flex-wrap gap-1.5">{sevChips}</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {timeSelect}
              {appSelect}
            </div>
            <Chip active={fl.anomaly} onClick={() => set({ anomaly: fl.anomaly ? null : '1' })}>
              {t('Only unusual')}
            </Chip>
            {toggles}
            {exportMenu}
          </div>
        </Drawer>
      )}

      {selId && <LogDrawer id={selId} known={rows.find((r) => r.id === selId)} terms={eff.parsed.terms} onClose={() => set({ id: null }, false)} onOpen={openRow} onOnlySource={onlySource} onHideSimilar={hideSimilar} />}
    </>
  );
}

// ---------- Top sources ----------
function SourceList({ items, active, onSelect }: { items: { app: string; n: number }[]; active: string | null; onSelect: (app: string) => void }) {
  const top = Math.max(1, ...items.map((i) => i.n));
  return (
    <ul className="-mx-2 flex flex-col">
      {items.map((i) => (
        <li key={i.app}>
          <button type="button" onClick={() => onSelect(i.app)} aria-pressed={active === i.app} className={`flex w-full flex-col gap-1 rounded-[var(--cc-radius-sm)] px-2 py-1 text-left ${active === i.app ? 'bg-accent-bg' : 'hover:bg-surface-2'}`}>
            <span className="flex w-full items-baseline gap-2 text-xs">
              <span className={`num min-w-0 flex-1 truncate ${active === i.app ? 'text-accent-fg' : 'text-fg-1'}`} title={i.app}>
                {i.app}
              </span>
              <span className="num text-fg-3">{f.count(i.n)}</span>
            </span>
            <span className="block h-0.5 rounded-full bg-bg-2">
              <span className="block h-full rounded-full" style={{ width: `${(i.n / top) * 100}%`, background: 'var(--cc-series-10)' }} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------- Categories ----------
interface CatCounts { m: Record<string, { n: number; warn: boolean; crit: boolean }>; all: number; issues: number; issuesCrit: boolean }

function CategoryList({ active, counts, loading, firewallNa, onSelect }: { active: string | null; counts: CatCounts; loading: boolean; firewallNa: boolean; onSelect: (c: string | null) => void }) {
  const item = (key: string | null, label: string, n: number | null, tone?: 'warn' | 'crit', hatch?: boolean) => {
    const on = active === key;
    return (
      <li key={key ?? 'all'}>
        <button
          type="button"
          onClick={() => onSelect(key)}
          aria-pressed={on}
          className={`flex h-8 w-full items-center gap-2 px-3 text-left text-sm transition-colors ${on ? 'bg-accent-bg text-accent-fg' : 'text-fg-2 hover:bg-surface-2'}`}
          style={on ? { boxShadow: 'inset 2px 0 0 var(--cc-accent)' } : undefined}
        >
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {hatch ? (
            <Tip content={t('Source not available')}>
              <span className="hatch inline-block h-3.5 w-7 rounded-[3px]" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-2)' }} aria-label={t('not available')} />
            </Tip>
          ) : loading ? (
            <Skeleton className="h-3 w-8" />
          ) : (
            <span className={`num text-xs ${tone === 'crit' ? 'text-crit-fg' : tone === 'warn' ? 'text-warn-fg' : 'text-fg-3'}`}>{f.count(n ?? 0)}</span>
          )}
        </button>
      </li>
    );
  };
  return (
    <ul className="flex flex-col py-1.5">
      {item(null, t('All'), counts.all)}
      {item(ISSUES, t('Errors & warnings'), counts.issues, counts.issuesCrit ? 'crit' : counts.issues ? 'warn' : undefined)}
      <li className="mx-3 my-1.5 border-t border-line-1" aria-hidden />
      {CATS.map((c) => {
        const x = counts.m[c.key];
        return item(c.key, catLabel(c.key), x?.n ?? 0, x?.crit ? 'crit' : x?.warn ? 'warn' : undefined, c.key === 'firewall' && firewallNa && !x?.n);
      })}
    </ul>
  );
}

function CategoryChips({ active, counts, onSelect }: { active: string | null; counts: CatCounts; onSelect: (c: string | null) => void }) {
  return (
    <>
      <Chip active={!active} count={f.count(counts.all)} onClick={() => onSelect(null)}>
        {t('All')}
      </Chip>
      <Chip active={active === ISSUES} count={f.count(counts.issues)} onClick={() => onSelect(ISSUES)}>
        {t('Errors & warnings')}
      </Chip>
      {CATS.map((c) => (
        <Chip key={c.key} active={active === c.key} count={c.key === 'firewall' && !counts.m[c.key]?.n ? '▨' : f.count(counts.m[c.key]?.n ?? 0)} onClick={() => onSelect(c.key)} title={c.key === 'firewall' ? t('Source not available') : undefined}>
          {catLabel(c.key)}
        </Chip>
      ))}
    </>
  );
}

function SevLegend() {
  const items: [string, string][] = [
    ['DEBUG', 'var(--cc-off)'],
    ['INFO', 'var(--cc-info)'],
    ['WARNING', 'var(--cc-warn)'],
    ['ERROR', 'color-mix(in oklab, var(--cc-crit) 70%, transparent)'],
    ['CRITICAL', 'var(--cc-crit)'],
  ];
  return (
    <div className="hidden flex-wrap items-center gap-x-3 text-2xs text-fg-3 sm:flex">
      {items.map(([k, c]) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="inline-block size-2 rounded-[2px]" style={{ background: c }} />
          {k}
        </span>
      ))}
    </div>
  );
}

// ---------- Active filters as chips ----------
function ActiveChips({ fl, eff, hidden, onClear }: { fl: Filters; eff: Effective; hidden: number; onClear: (k: string) => void }) {
  const chips: { k: string; label: string }[] = [];
  if (fl.cat) chips.push({ k: 'cat', label: t('Category: {v}', { v: fl.cat === ISSUES ? t('Errors & warnings') : catLabel(fl.cat) }) });
  if (fl.sev.length) chips.push({ k: 'sev', label: t('Level: {v}', { v: fl.sev.join(', ') }) });
  if (fl.from) chips.push({ k: 'time', label: `${f.dateShort(fl.from)} ${f.timeShort(fl.from)} – ${fl.to ? f.timeShort(fl.to) : t('now')}` });
  if (fl.app) chips.push({ k: 'app', label: t('Source: {v}', { v: fl.app }) });
  if (fl.source) chips.push({ k: 'source', label: t('Source: {v}', { v: fl.source }) });
  if (fl.anomaly) chips.push({ k: 'anomaly', label: t('Only unusual') });
  const p = eff.parsed;
  if (p.app || p.cat || p.sevs || p.phrases.length || p.excludes.length)
    chips.push({
      k: 'q',
      label: [
        t('Search:'),
        p.app && t('source {v}', { v: p.app }),
        p.cat && t('category {v}', { v: catLabel(p.cat) }),
        p.sevs && t('level {v}', { v: p.sevs.join('/') }),
        ...p.phrases.map((x) => t('“{v}”', { v: x })),
        ...p.excludes.map((x) => t('without {v}', { v: x })),
      ]
        .filter(Boolean)
        .join(' '),
    });
  if (hidden) chips.push({ k: 'hidden', label: tn(hidden, '{n} pattern hidden', '{n} patterns hidden', { n: f.count(hidden) }) });
  if (!chips.length) return null;
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <Chip key={c.k} active onRemove={() => onClear(c.k)}>
          {c.k === 'hidden' && <EyeOff className="size-3" />}
          {c.label}
        </Chip>
      ))}
    </div>
  );
}

// ---------- Export ----------
function ExportMenu({ eff }: { eff: Effective }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, [open]);
  // The export endpoint knows category, level, search and time; it does not know source, anomaly and phrases.
  const base = queryString({ ...eff, app: null, source: null, anomaly: false });
  const ignored = [eff.app || eff.source ? t('source') : null, eff.anomaly ? t('anomaly') : null, eff.parsed.phrases.length || eff.parsed.excludes.length ? t('phrases/exclusions') : null].filter(Boolean);
  return (
    <div ref={ref} className="relative flex-none">
      <Button icon={<Download />} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Export
      </Button>
      {open && (
        <div className="cc-popover absolute right-0 top-full z-popover mt-1 w-72 p-2" role="menu">
          <a role="menuitem" className="flex h-8 items-center rounded-[var(--cc-radius-sm)] px-2 text-sm text-fg-1 hover:bg-surface-2" href={`/api/logs/export?format=csv&${base}`} download onClick={() => setOpen(false)}>
            {t('Selection as CSV')}
          </a>
          <a role="menuitem" className="flex h-8 items-center rounded-[var(--cc-radius-sm)] px-2 text-sm text-fg-1 hover:bg-surface-2" href={`/api/logs/export?format=json&${base}`} download onClick={() => setOpen(false)}>
            {t('Selection as JSON')}
          </a>
          <p className="px-2 pt-1.5 text-xs text-fg-3">
            {t('At most {n} lines, newest first.', { n: f.count(50000) })}
            {ignored.length ? ` ${t('Not applied: {list}.', { list: ignored.join(', ') })}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}

