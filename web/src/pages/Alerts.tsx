// Alerts (DESIGN §7.11): Active · History · Rules · Channels. Rule editor as a sentence with preview in a drawer.
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Plus, CheckCheck, Archive, Bell, BellOff } from 'lucide-react';
import { Panel, PageGrid, PageHeader, Tabs, Chip, Count, Pill, Button, Toggle, Segmented, Skeleton, ErrorState, EmptyState, DataTable, TopList, toast, type Column } from '@/components/ui';
import { AlertCard } from '@/components/domain';
import { api, ApiError } from '@/lib/api';
import { useApi, useMedia } from '@/lib/hooks';
import { useTopic, useStream, useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import type { Alert } from '@/shell/types';
import { StackedBars, bucketRange, bucketOf } from './services/StackedBars';
import { RespPanel } from './services/RespPanel';
import { RuleEditor } from './alerts/RuleEditor';
import { ChannelsTab, type ChannelsResp } from './alerts/Channels';
import { type Rule, type RulesResp, type Level, LEVEL_LABEL, LEVEL_RANK, conditionText, ruleLevel, causeLink, notifiedChannels, fmtVal, evalNow } from './alerts/rules';
import { t, tn, useLocale } from '@/i18n';

type Tab = 'active' | 'history' | 'rules' | 'channels';
interface AlertsResp { active: Alert[]; history: Alert[] }

export default function Alerts() {
  const [sp, setSp] = useSearchParams();
  useLocale();
  const tab = (['active', 'history', 'rules', 'channels'].includes(sp.get('tab') ?? '') ? sp.get('tab') : 'active') as Tab;
  const setParam = (k: string, v: string | null) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (v === null) n.delete(k);
      else n.set(k, v);
      return n;
    }, { replace: true });

  const alerts = useApi<AlertsResp>('/alerts', { refreshMs: 60000 });
  const live = useTopic<Alert[]>('alerts');
  useStream('alerts.new', () => alerts.reload());
  const rules = useApi<RulesResp>('/alerts/rules', { refreshMs: tab === 'rules' ? 15000 : undefined });
  const active = live.data ?? alerts.data?.active;
  const openCount = active?.filter((a) => !a.ended).length ?? 0;
  const ruleById = useMemo(() => new Map((rules.data?.rules ?? []).map((r) => [r.id, r])), [rules.data]);

  const [editor, setEditor] = useState<{ rule: Rule; isNew: boolean } | null>(null);

  return (
    <>
      <PageHeader title="Alerts" sub={t('Rules, active alerts and notification channels')}>
        {tab === 'rules' && rules.data && (
          <Button
            variant="primary"
            icon={<Plus />}
            onClick={() =>
              setEditor({ isNew: true, rule: { id: `custom-${Date.now().toString(36)}`, name: '', kind: 'metric', metric: Object.keys(rules.data!.metrics)[0] ?? 'cpu.total', op: '>', warn: null, crit: null, forSec: 60, hyst: 0, enabled: true, notify: true } })
            }
          >
            {t('Rule')}
          </Button>
        )}
      </PageHeader>
      <Tabs
        className="mb-3 overflow-y-hidden"
        value={tab}
        onChange={(v) => setParam('tab', v === 'active' ? null : v)}
        tabs={[
          { value: 'active', label: <span className="inline-flex items-center gap-1.5">{t('Active')} {openCount > 0 && <Count n={openCount} tone={active?.some((a) => !a.ended && a.level === 'crit') ? 'crit' : 'warn'} />}</span> },
          { value: 'history', label: t('History') },
          { value: 'rules', label: t('Rules') },
          { value: 'channels', label: t('Channels') },
        ]}
      />
      {tab === 'active' && <ActiveTab active={active} history={alerts.data?.history} error={alerts.error} reload={alerts.reload} ruleById={ruleById} level={sp.get('level') as Level | null} setLevel={(l) => setParam('level', l)} liveTs={live.ts} />}
      {tab === 'history' && <HistoryTab history={alerts.data?.history} error={alerts.error} reload={alerts.reload} rules={rules.data} ruleById={ruleById} level={sp.get('level') as Level | null} setLevel={(l) => setParam('level', l)} />}
      {tab === 'rules' && <RulesTab rules={rules.data} error={rules.error} reload={rules.reload} history={alerts.data?.history} onEdit={(r) => setEditor({ rule: r, isNew: false })} />}
      {tab === 'channels' && <ChannelsTab history={alerts.data?.history} />}
      {editor && rules.data && <EditorHost editor={editor} info={rules.data} onClose={() => setEditor(null)} onSaved={rules.reload} />}
    </>
  );
}

function EditorHost({ editor, info, onClose, onSaved }: { editor: { rule: Rule; isNew: boolean }; info: RulesResp; onClose: () => void; onSaved: () => void }) {
  const ch = useApi<ChannelsResp>('/channels');
  return <RuleEditor open rule={editor.rule} isNew={editor.isNew} info={info} channels={ch.data as any} onClose={onClose} onSaved={onSaved} />;
}

/** Today: time only; otherwise date and time. */
function shortTs(ts: number): string {
  return new Date(ts).toDateString() === new Date().toDateString() ? f.time(ts) : f.dateTime(ts);
}

async function runAll(ids: number[], action: 'ack' | 'archive') {
  let ok = 0;
  let lastErr: string | null = null;
  for (const id of ids) {
    try {
      await api.post(`/alerts/${id}/${action}`);
      ok++;
    } catch (e) {
      lastErr = e instanceof ApiError ? e.message : String(e);
    }
  }
  if (lastErr) toast({ tone: 'crit', title: action === 'ack' ? t('{ok} of {n} acknowledged', { ok, n: ids.length }) : t('{ok} of {n} archived', { ok, n: ids.length }), detail: lastErr });
  else if (action === 'ack') toast({ tone: 'ok', title: tn(ids.length, 'Alert acknowledged', '{n} alerts acknowledged') });
  else toast({ tone: 'ok', title: tn(ids.length, 'Alert archived', '{n} alerts archived') });
}

function ActiveTab({ active, history, error, reload, ruleById, level, setLevel, liveTs }: { active: Alert[] | undefined; history: Alert[] | undefined; error: ApiError | null; reload: () => void; ruleById: Map<string, Rule>; level: Level | null; setLevel: (l: Level | null) => void; liveTs: number | null }) {
  const nav = useNavigate();
  const [onlyUnacked, setOnlyUnacked] = useState(false);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const narrow = useMedia('(max-width: 639px)');
  const now = useNowCoarse();
  useLocale();
  const list = useMemo(
    () =>
      (active ?? [])
        .filter((a) => (!level || a.level === level) && (!onlyUnacked || !a.acked))
        .sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.started - a.started),
    [active, level, onlyUnacked],
  );
  const counts = useMemo(() => {
    const c = { crit: 0, warn: 0, info: 0 };
    for (const a of active ?? []) if (!a.ended) c[a.level]++;
    return c;
  }, [active]);

  const act = async (ids: number[], action: 'ack' | 'archive') => {
    setBusy(true);
    await runAll(ids, action);
    setBusy(false);
    setSel(new Set());
    reload();
  };
  const selected = list.filter((a) => sel.has(a.id));
  const ackable = selected.filter((a) => !a.acked && !a.ended).map((a) => a.id);
  const archivable = selected.filter((a) => a.ended).map((a) => a.id);

  // 7-day history per day by level
  const chart = useMemo(() => {
    const day = 86400e3;
    const buckets = bucketRange(now - 6 * day, now, day);
    const idx = new Map(buckets.map((b, i) => [b, i]));
    const data: Record<Level, number[]> = { crit: buckets.map(() => 0), warn: buckets.map(() => 0), info: buckets.map(() => 0) };
    const top = new Map<string, number>();
    for (const a of history ?? []) {
      if (a.started < buckets[0]) continue;
      const i = idx.get(bucketOf(a.started, day));
      if (i !== undefined) data[a.level][i]++;
      top.set(a.rule_id, (top.get(a.rule_id) ?? 0) + 1);
    }
    return { buckets, data, top: [...top.entries()].sort((a, b) => b[1] - a[1]) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, Math.floor(now / 3600e3)]);

  const levelChip = (l: Level) => (
    <Chip key={l} active={level === l} count={counts[l]} onClick={() => setLevel(level === l ? null : l)}>
      {LEVEL_LABEL[l]}
    </Chip>
  );

  return (
    <PageGrid>
      <RespPanel
        live
        title={t('Active alerts')}
        meta={active ? t('{n} shown', { n: list.length }) : undefined}
        bodyClassName="max-sm:p-2"
        className="col-span-4 sm:col-span-8 md:col-span-12 lg:col-span-7 xl:col-span-10 2xl:col-span-16"
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            {(['crit', 'warn', 'info'] as Level[]).map(levelChip)}
            <Chip active={onlyUnacked} onClick={() => setOnlyUnacked((v) => !v)}>{t('unacknowledged only')}</Chip>
          </div>
        }
        footer={<span>{t('Sorted by level, then start. Acknowledged alerts stay dimmed until resolved; resolved alerts can be archived.')}</span>}
      >
        {error && !active ? (
          <ErrorState reason={t('The alerts could not be loaded.')} detail={error.message} onRetry={reload} />
        ) : !active ? (
          <Skeleton lines={6} />
        ) : list.length === 0 ? (
          active.length === 0 ? <EmptyState ok title={t('No active alerts')} /> : <EmptyState title={t('No entries match this filter')} onReset={() => { setLevel(null); setOnlyUnacked(false); }} />
        ) : (
          <div className="flex flex-col gap-2" aria-live="polite">
            <div className={`flex flex-wrap items-center gap-2 text-sm ${narrow && !selected.length ? 'hidden' : ''}`}>
              <label className="inline-flex items-center gap-2 text-fg-3">
                <input type="checkbox" className="size-4 accent-[var(--cc-accent)]" checked={selected.length === list.length && list.length > 0} onChange={(e) => setSel(e.target.checked ? new Set(list.map((a) => a.id)) : new Set())} />
                {t('select all')}
              </label>
              {selected.length > 0 && (
                <>
                  <span className="num text-fg-2">{t('{n} selected', { n: selected.length })}</span>
                  <Button size="sm" icon={<CheckCheck />} disabled={busy || !ackable.length} onClick={() => act(ackable, 'ack')}>{t('Acknowledge ({n})', { n: ackable.length })}</Button>
                  <Button size="sm" variant="tertiary" icon={<Archive />} disabled={busy || !archivable.length} onClick={() => act(archivable, 'archive')} title={t('Resolved alerts only')}>{t('Archive ({n})', { n: archivable.length })}</Button>
                </>
              )}
            </div>
            {list.map((a) => {
              const cause = causeLink(a, ruleById.get(a.rule_id));
              return (
                <div key={a.id} className={`grid ${narrow ? 'grid-cols-1' : 'grid-cols-[auto_minmax(0,1fr)]'} items-start gap-2.5 ${liveTs && Date.now() - a.started < 10000 ? 'cc-enter' : ''}`}>
                  {!narrow && <input
                    type="checkbox"
                    aria-label={t('Select {title}', { title: a.title })}
                    className="mt-4 size-4 accent-[var(--cc-accent)]"
                    checked={sel.has(a.id)}
                    onChange={(e) =>
                      setSel((s) => {
                        const n = new Set(s);
                        e.target.checked ? n.add(a.id) : n.delete(a.id);
                        return n;
                      })
                    }
                  />}
                  <AlertCard
                    a={a}
                    busy={busy}
                    onAck={() => act([a.id], 'ack')}
                    onArchive={a.ended ? () => act([a.id], 'archive') : undefined}
                    onCause={cause ? () => nav(cause) : undefined}
                  />
                </div>
              );
            })}
          </div>
        )}
      </RespPanel>
      <div className="col-span-4 flex flex-col gap-[var(--cc-gap)] sm:col-span-8 md:col-span-12 lg:col-span-5 xl:col-span-6 2xl:col-span-8">
        <Panel title={t('Trend')} meta={t('7 d · by level')} footer={<span>{t('From the last 300 alerts')}</span>}>
          {!history ? (
            <Skeleton className="h-36" />
          ) : (
            <>
              <StackedBars
                buckets={chart.buckets}
                bucketMs={86400e3}
                series={[
                  { key: 'crit', name: LEVEL_LABEL.crit, color: 'var(--cc-crit)', data: chart.data.crit },
                  { key: 'warn', name: LEVEL_LABEL.warn, color: 'var(--cc-warn)', data: chart.data.warn },
                  { key: 'info', name: LEVEL_LABEL.info, color: 'var(--cc-info)', data: chart.data.info },
                ]}
                ariaLabel={t('Alerts in the last 7 days: {crit} critical, {warn} warnings, {info} notices', { crit: chart.data.crit.reduce((a, b) => a + b, 0), warn: chart.data.warn.reduce((a, b) => a + b, 0), info: chart.data.info.reduce((a, b) => a + b, 0) })}
              />
              <div className="mt-2 flex flex-wrap gap-x-4 text-xs text-fg-3">
                {(['crit', 'warn', 'info'] as Level[]).map((l) => (
                  <span key={l} className="inline-flex items-center gap-1.5">
                    <span className="cc-dot" data-tone={l} aria-hidden />
                    {LEVEL_LABEL[l]}
                  </span>
                ))}
              </div>
            </>
          )}
        </Panel>
        <Panel title={t('Most frequent rules')} meta={t('7 d')}>
          {!history ? (
            <Skeleton lines={5} />
          ) : chart.top.length === 0 ? (
            <EmptyState ok title={t('No alerts in 7 days')} />
          ) : (
            <TopList items={chart.top} name={([id]) => ruleById.get(id)?.name ?? id} value={([, n]) => n} display={([, n]) => f.times(n)} />
          )}
        </Panel>
      </div>
    </PageGrid>
  );
}

function HistoryTab({ history, error, reload, rules, ruleById, level, setLevel }: { history: Alert[] | undefined; error: ApiError | null; reload: () => void; rules: RulesResp | undefined; ruleById: Map<string, Rule>; level: Level | null; setLevel: (l: Level | null) => void }) {
  const [rule, setRule] = useState('');
  const [range, setRange] = useState<'24h' | '7d' | '30d' | 'all'>('7d');
  const now = useNowCoarse();
  const span = { '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, all: Infinity }[range];
  const rows = (history ?? []).filter((a) => (!level || a.level === level) && (!rule || a.rule_id === rule) && now - a.started <= span);
  const unitOf = (a: Alert) => {
    const r = ruleById.get(a.rule_id);
    return r?.kind === 'metric' ? rules?.metrics[r.metric]?.unit ?? '' : '';
  };
  const cols: Column<Alert>[] = [
    { key: 'start', header: t('Start'), width: '7.25rem', sort: (a) => a.started, cell: (a) => <span className="num">{shortTs(a.started)}</span>, title: (a) => f.dateTime(a.started), mobile: 'secondary' },
    { key: 'end', header: t('End'), width: '7.25rem', sort: (a) => a.ended ?? Infinity, cell: (a) => (a.ended ? <span className="num">{shortTs(a.ended)}</span> : <Pill tone={a.level}>{t('active')}</Pill>), title: (a) => (a.ended ? f.dateTime(a.ended) : undefined) },
    { key: 'dur', header: t('Duration'), width: '6rem', align: 'right', sort: (a) => (a.ended ?? now) - a.started, cell: (a) => f.duration(((a.ended ?? now) - a.started) / 1000) },
    { key: 'lvl', header: t('Level'), width: '6.5rem', sort: (a) => LEVEL_RANK[a.level], cell: (a) => <Pill tone={a.level}>{LEVEL_LABEL[a.level]}</Pill>, mobile: 'primary' },
    { key: 'title', header: t('Rule · Trigger'), cell: (a) => <span className="text-fg-1">{a.title}</span>, title: (a) => [a.title, a.detail].filter(Boolean).join(' · '), mobile: 'primary' },
    { key: 'val', header: t('Value'), width: '6rem', align: 'right', sort: (a) => a.value, cell: (a) => (a.value === null ? <span className="text-fg-4">–</span> : fmtVal(a.value, unitOf(a))) },
    { key: 'ack', header: t('Acknowledged'), width: '7.25rem', sort: (a) => a.acked, cell: (a) => (a.acked ? <span className="num">{shortTs(a.acked)}</span> : <span className="text-fg-4">–</span>), title: (a) => (a.acked ? f.dateTime(a.acked) : undefined) },
    {
      key: 'ch', header: t('Channels'), width: '7rem',
      cell: (a) => {
        const n = notifiedChannels(a);
        if (!n.opened.length && !n.failed.length) return <span className="text-fg-4">–</span>;
        return (
          <span className="inline-flex items-center gap-1">
            {n.opened.length > 0 && <span className="inline-flex items-center gap-1"><Bell className="size-3" aria-hidden />{n.opened.join(', ')}</span>}
            {n.failed.length > 0 && <Pill tone="crit" icon={<BellOff aria-hidden />}>{n.failed.join(', ')}</Pill>}
          </span>
        );
      },
    },
  ];
  const usedRules = [...new Set((history ?? []).map((a) => a.rule_id))];
  return (
    <RespPanel
      title={t('History')}
      meta={history ? t('{n} of {total}', { n: f.count(rows.length), total: f.count(history.length) }) : undefined}
      flush
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          {(['crit', 'warn', 'info'] as Level[]).map((l) => (
            <Chip key={l} active={level === l} onClick={() => setLevel(level === l ? null : l)}>{LEVEL_LABEL[l]}</Chip>
          ))}
          <select className="cc-input h-[1.625rem] w-auto py-0 text-xs" aria-label={t('Rule')} value={rule} onChange={(e) => setRule(e.target.value)}>
            <option value="">{t('all rules')}</option>
            {usedRules.map((id) => (
              <option key={id} value={id}>{ruleById.get(id)?.name ?? id}</option>
            ))}
          </select>
          <Segmented size="sm" label={t('Time range')} value={range} onChange={setRange} options={[{ value: '24h', label: t('24 h') }, { value: '7d', label: t('7 d') }, { value: '30d', label: t('30 d') }, { value: 'all', label: t('all') }]} />
        </div>
      }
      footer={<span>{t('The last 300 alerts, newest first. Who acknowledged an alert is not recorded.')}</span>}
    >
      {error && !history ? (
        <div className="p-4"><ErrorState reason={t('The history could not be loaded.')} detail={error.message} onRetry={reload} /></div>
      ) : !history ? (
        <div className="p-4"><Skeleton lines={8} /></div>
      ) : (
        <DataTable rows={rows} columns={cols} rowKey={(a) => String(a.id)} initialSort={{ key: 'start', dir: 'desc' }} maxHeight="calc(100dvh - 16rem)" empty={<EmptyState title={t('No entries match this filter')} onReset={() => { setLevel(null); setRule(''); setRange('all'); }} />} />
      )}
    </RespPanel>
  );
}

function RulesTab({ rules, error, reload, history, onEdit }: { rules: RulesResp | undefined; error: ApiError | null; reload: () => void; history: Alert[] | undefined; onEdit: (r: Rule) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const lastFired = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of history ?? []) m.set(a.rule_id, Math.max(m.get(a.rule_id) ?? 0, a.started));
    return m;
  }, [history]);
  if (error && !rules) return <Panel title={t('Rules')}><ErrorState reason={t('The rules could not be loaded.')} detail={error.message} onRetry={reload} /></Panel>;
  const toggle = async (r: Rule, enabled: boolean) => {
    setBusy(r.id);
    try {
      await api.put('/alerts/rules', { rules: [{ ...r, enabled }] });
      toast({ tone: 'ok', title: enabled ? t('Rule “{name}” enabled', { name: r.name }) : t('Rule “{name}” disabled', { name: r.name }) });
      reload();
    } catch (e) {
      toast({ tone: 'crit', title: t('Saving failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  };
  const cols: Column<Rule>[] = [
    {
      key: 'on', header: t('On'), width: '3.75rem',
      cell: (r) => (
        <span onClick={(e) => e.stopPropagation()}>
          <Toggle checked={r.enabled} disabled={busy === r.id} onChange={(v) => toggle(r, v)} />
        </span>
      ),
    },
    { key: 'name', header: t('Name'), sort: (r) => r.name, cell: (r) => <span className={r.enabled ? 'text-fg-1' : 'text-fg-3'}>{r.name}</span>, mobile: 'primary', title: (r) => r.name },
    { key: 'cond', header: t('Condition'), cell: (r) => (rules ? conditionText(r, rules) : ''), title: (r) => (rules ? conditionText(r, rules) : undefined) },
    {
      key: 'lvl', header: t('Level'), width: '6.5rem', sort: (r) => LEVEL_RANK[ruleLevel(r) ?? 'info'], mobile: 'primary',
      cell: (r) => {
        const l = ruleLevel(r);
        return l ? <Pill tone={l}>{LEVEL_LABEL[l]}</Pill> : <span className="text-fg-4">–</span>;
      },
    },
    {
      key: 'now', header: t('Current'), width: '9rem',
      cell: (r) => {
        if (r.kind !== 'metric' || !rules) return <span className="text-fg-4">–</span>;
        const m = rules.metrics[r.metric];
        const vals = (m?.current ?? []).filter((c) => c.value !== null);
        if (!vals.length) return <span className="text-fg-4">–</span>;
        const worst = vals.reduce((a, b) => ((r.op === '>' ? (b.value ?? 0) > (a.value ?? 0) : (b.value ?? 0) < (a.value ?? 0)) ? b : a));
        const ev = evalNow(r, worst.value);
        return (
          <span className="num inline-flex items-center gap-1.5" title={`${worst.subject}: ${fmtVal(worst.value, m.unit)}`} style={{ color: ev === 'crit' ? 'var(--cc-crit-text)' : ev === 'warn' ? 'var(--cc-warn-text)' : undefined }}>
            {fmtVal(worst.value, m.unit)}
            {vals.length > 1 && <span className="truncate text-xs text-fg-3">{worst.subject}</span>}
          </span>
        );
      },
    },
    { key: 'notify', header: t('Notify'), width: '5.5rem', cell: (r) => (r.notify ? <span className="inline-flex items-center gap-1"><Bell className="size-3" aria-hidden />{t('yes')}</span> : <span className="text-fg-3">{t('display only')}</span>) },
    { key: 'last', header: t('Last fired'), width: '9rem', sort: (r) => lastFired.get(r.id) ?? 0, cell: (r) => (lastFired.get(r.id) ? <span className="num">{f.relative(lastFired.get(r.id))}</span> : <span className="text-fg-4">–</span>) },
  ];
  return (
    <Panel title={t('Rules')} meta={rules ? t('{n} of {total} active', { n: rules.rules.filter((r) => r.enabled).length, total: rules.rules.length }) : undefined} flush footer={<span>{t('Click a rule to open the editor. “Current” shows the worst value across all subjects.')}</span>}>
      {!rules ? (
        <div className="p-4"><Skeleton lines={10} /></div>
      ) : (
        <DataTable rows={rules.rules} columns={cols} rowKey={(r) => r.id} onRowClick={onEdit} empty={<EmptyState title={t('No rules')} />} />
      )}
    </Panel>
  );
}
