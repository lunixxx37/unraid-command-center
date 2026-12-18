// Rule editor as a readable sentence with preview (DESIGN §7.11). Drawer 640 px, full-screen sheet on smartphones.
import { useEffect, useMemo, useState } from 'react';
import { Drawer, Button, Toggle, Pill, Bar, TimeSeries, Skeleton, Unavailable, niceMax, toast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { useHistory } from '@/lib/series';
import * as f from '@/lib/format';
import { type Rule, type MetricRule, type EventRule, type RulesResp, type Level, LEVEL_LABEL, DURATIONS, durLabel, fmtVal, evalNow, historyKey, simulate } from './rules';
import { t, tn, useLocale } from '@/i18n';

interface ChannelsLite { [id: string]: { enabled: boolean; minLevel: Level; configured: boolean | null } }
const chName = (id: string) => ({ ntfy: 'ntfy', discord: 'Discord', telegram: 'Telegram', email: t('Email') } as Record<string, string>)[id] ?? id;
const RANK: Record<Level, number> = { info: 0, warn: 1, crit: 2 };

const sel = 'cc-input inline-block w-auto py-0 align-middle';
const num = 'cc-input num inline-block w-[5.5rem] text-right align-middle';

export function RuleEditor({ open, rule, isNew, info, channels, onClose, onSaved }: { open: boolean; rule: Rule | null; isNew: boolean; info: RulesResp; channels: ChannelsLite | undefined; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState<Rule | null>(rule);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useLocale();
  useEffect(() => {
    setDraft(rule);
    setErr(null);
  }, [rule]);
  if (!open || !draft) return null;
  const set = (p: Partial<MetricRule> | Partial<EventRule>) => setDraft((d) => (d ? ({ ...d, ...p } as Rule) : d));
  const lvl: Level = draft.kind === 'event' ? draft.level : draft.crit !== null ? 'crit' : 'warn';
  const chList = channels ? Object.entries(channels).filter(([, c]) => c.enabled && c.configured !== false) : [];

  const validate = (): string | null => {
    if (!draft.name.trim()) return t('Name is missing.');
    if (draft.kind === 'metric') {
      if (draft.warn === null && draft.crit === null) return t('Enter at least one threshold.');
      if (draft.warn !== null && draft.crit !== null && (draft.op === '>' ? draft.crit < draft.warn : draft.crit > draft.warn)) return t('The critical threshold must lie beyond the warning threshold.');
    }
    return null;
  };
  const save = async () => {
    const v = validate();
    if (v) return setErr(v);
    setBusy(true);
    try {
      await api.put('/alerts/rules', { rules: [draft] });
      toast({ tone: 'ok', title: t('Rule “{name}” saved', { name: draft.name }) });
      onSaved();
      onClose();
    } catch (e) {
      toast({ tone: 'crit', title: t('Saving failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="40rem"
      title={isNew ? t('New rule') : draft.name}
      status={<Pill tone={draft.enabled ? 'ok' : 'off'}>{draft.enabled ? t('active') : t('off')}</Pill>}
    >
      <div className="flex flex-col gap-5">
        <label className="flex flex-col gap-1.5">
          <span className="label-micro">{t('Name')}</span>
          <input className="cc-input" value={draft.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} />
        </label>

        {/* Sentence */}
        <div className="rounded-[var(--cc-radius-md)] border border-line-1 bg-bg-2 p-4 text-base leading-[2.6rem] text-fg-2">
          {draft.kind === 'metric' ? <MetricSentence r={draft} info={info} set={set} isNew={isNew} /> : <EventSentence r={draft} info={info} set={set} />}
          <span>
            {' '}<b className="font-semibold text-fg-1">{t('then')}</b>{' '}
            <span className="whitespace-nowrap">
              <Toggle checked={draft.notify} onChange={(v) => set({ notify: v })} label={draft.notify ? t('notify') : t('display only')} />
            </span>
            .
          </span>
        </div>

        <div className="flex flex-col gap-1 text-sm">
          <span className="label-micro">{t('Channels')}</span>
          {!draft.notify ? (
            <span className="text-fg-3">{t('No notification. The alert appears only in the status bar and under Alerts.')}</span>
          ) : chList.length === 0 ? (
            <span className="text-warn-fg">{t('No channel is configured and active. Set up channels under Alerts › Channels.')}</span>
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {chList.map(([id, c]) => (
                <Pill key={id} tone={RANK[c.minLevel] <= RANK[lvl] ? 'ok' : 'off'} icon={false} tip={t('sends at {level} and above', { level: LEVEL_LABEL[c.minLevel] })}>
                  {chName(id)} {RANK[c.minLevel] <= RANK[lvl] ? '' : t('· not at this level')}
                </Pill>
              ))}
            </span>
          )}
          <span className="text-xs text-fg-3">{t('Channels apply to all rules and send from their configured minimum level.')}</span>
        </div>

        <div className="flex items-center gap-3">
          <Toggle checked={draft.enabled} onChange={(v) => set({ enabled: v })} label={t('Rule active')} />
        </div>

        {draft.kind === 'metric' && <Preview r={draft} info={info} />}

        {err && <p className="text-sm text-crit-fg">{err}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-1 pt-4">
          <span className="mr-auto text-xs text-fg-3">{isNew ? t('New rules can be disabled later but not deleted.') : t('Default rules can be disabled but not deleted.')}</span>
          <Button variant="tertiary" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" onClick={save} disabled={busy}>{busy ? t('Saving …') : t('Save')}</Button>
        </div>
      </div>
    </Drawer>
  );
}

function MetricSentence({ r, info, set, isNew }: { r: MetricRule; info: RulesResp; set: (p: Partial<MetricRule>) => void; isNew: boolean }) {
  const m = info.metrics[r.metric];
  const unit = m?.unit ?? '';
  const durs = DURATIONS.includes(r.forSec) ? DURATIONS : [...DURATIONS, r.forSec].sort((a, b) => a - b);
  const numIn = (v: number | null, on: (n: number | null) => void, label: string) => (
    <input className={num} aria-label={label} inputMode="decimal" value={v ?? ''} placeholder="–" onChange={(e) => {
      const txt = e.target.value.replace(',', '.').trim();
      on(txt === '' ? null : Number.isFinite(Number(txt)) ? Number(txt) : v);
    }} />
  );
  return (
    <span>
      <b className="font-semibold text-fg-1">{t('If')}</b>{' '}
      <select className={sel} value={r.metric} disabled={!isNew} aria-label={t('Metric')} onChange={(e) => set({ metric: e.target.value })}>
        {Object.entries(info.metrics).map(([k, v]) => (
          <option key={k} value={k}>{v.label}</option>
        ))}
      </select>{' '}
      <span className="text-fg-3">{t('(per {subject})', { subject: m?.current.length === 1 ? m.current[0].subject : t('subject') })}</span>{' '}
      <select className={sel} value={r.op} aria-label={t('Comparison')} onChange={(e) => set({ op: e.target.value as '>' | '<' })}>
        <option value=">">{t('is above')}</option>
        <option value="<">{t('is below')}</option>
      </select>{' '}
      <span className="whitespace-nowrap">{numIn(r.warn, (n) => set({ warn: n }), t('Warning threshold'))} <span className="text-fg-3">{unit}</span> <span className="text-warn-fg">{LEVEL_LABEL.warn}</span></span>{' '}
      <span className="text-fg-3">{t('or')}</span>{' '}
      <span className="whitespace-nowrap">{numIn(r.crit, (n) => set({ crit: n }), t('Critical threshold'))} <span className="text-fg-3">{unit}</span> <span className="text-crit-fg">{LEVEL_LABEL.crit}</span></span>{' '}
      <b className="font-semibold text-fg-1">{t('for longer than')}</b>{' '}
      <select className={sel} value={r.forSec} aria-label={t('Duration')} onChange={(e) => set({ forSec: Number(e.target.value) })}>
        {durs.map((d) => (
          <option key={d} value={d}>{durLabel(d)}</option>
        ))}
      </select>
      , <span className="text-fg-3">{t('clear at')}</span> <span className="whitespace-nowrap">{numIn(r.hyst, (n) => set({ hyst: n ?? 0 }), t('Hysteresis'))} <span className="text-fg-3">{r.op === '<' ? t('{unit} above the threshold', { unit }) : t('{unit} below the threshold', { unit })}</span></span>,
    </span>
  );
}

function EventSentence({ r, info, set }: { r: EventRule; info: RulesResp; set: (p: Partial<EventRule>) => void }) {
  const hasThr = r.event === 'service.down' || r.event === 'login.failed';
  return (
    <span>
      <b className="font-semibold text-fg-1">{t('If')}</b> <span className="text-fg-1">{info.events[r.event] ?? r.event}</span>
      {hasThr && (
        <>
          {' '}
          <span className="text-fg-3">{r.event === 'service.down' ? t('after') : t('at least')}</span>{' '}
          <input className="cc-input num inline-block w-[4.5rem] text-right align-middle" aria-label={t('Threshold')} inputMode="numeric" value={r.threshold ?? ''} onChange={(e) => set({ threshold: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value) || 1) })} />{' '}
          {r.event === 'service.down' ? (
            <span className="text-fg-3">{t('consecutive failures')}</span>
          ) : (
            <>
              <span className="text-fg-3">{t('attempts within')}</span>{' '}
              <input className="cc-input num inline-block w-[4.5rem] text-right align-middle" aria-label={t('Window in minutes')} inputMode="numeric" value={r.windowMin ?? ''} onChange={(e) => set({ windowMin: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value) || 1) })} />{' '}
              <span className="text-fg-3">min</span>
            </>
          )}
        </>
      )}
      , <b className="font-semibold text-fg-1">{t('level')}</b>{' '}
      <select className={sel} value={r.level} aria-label={t('Level')} onChange={(e) => set({ level: e.target.value as Level })}>
        <option value="crit">{LEVEL_LABEL.crit}</option>
        <option value="warn">{LEVEL_LABEL.warn}</option>
        <option value="info">{LEVEL_LABEL.info}</option>
      </select>
      ,
    </span>
  );
}

/** Preview: current values per subject, 24 h history with thresholds and "would have fired n times". */
function Preview({ r, info }: { r: MetricRule; info: RulesResp }) {
  const m = info.metrics[r.metric];
  const subjects = m?.current ?? [];
  const [subject, setSubject] = useState<string>(subjects[0]?.subject ?? '');
  useEffect(() => {
    if (!subjects.some((s) => s.subject === subject)) setSubject(subjects[0]?.subject ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.metric]);
  const settings = useApi<{ settings: { pingTargets: { id: string; label: string }[] } }>(r.metric.startsWith('ping.') ? '/settings' : null);
  const hk = historyKey(r.metric, subject, settings.data?.settings.pingTargets ?? []);
  const unit = m?.unit ?? '';
  const max = Math.max(1, ...subjects.map((s) => s.value ?? 0), r.crit ?? 0, r.warn ?? 0) * 1.1;
  return (
    <div className="flex flex-col gap-3">
      <div className="label-micro">{t('Preview · current values')}</div>
      {subjects.length === 0 ? (
        <p className="text-sm text-fg-3">{t('No value is currently available for this metric.')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {subjects.map((s) => {
            const ev = evalNow(r, s.value);
            const pct = (x: number | null) => (x === null ? undefined : (x / max) * 100);
            return (
              <li key={s.subject}>
                <button type="button" className={`grid w-full grid-cols-[minmax(0,8rem)_minmax(0,1fr)_5rem_auto] items-center gap-3 rounded-[var(--cc-radius-sm)] px-1.5 py-1 text-left text-sm ${subject === s.subject ? 'bg-surface-2' : 'hover:bg-surface-2'}`} onClick={() => setSubject(s.subject)} aria-pressed={subject === s.subject}>
                  <span className="truncate text-fg-1">{s.subject}</span>
                  <Bar value={s.value} max={max} tone={ev === 'crit' ? 'crit' : ev === 'warn' ? 'warn' : undefined} ticks={[pct(r.warn), pct(r.crit)].filter((x): x is number => x !== undefined)} />
                  <span className="num text-right text-fg-1">{fmtVal(s.value, unit)}</span>
                  {ev === null ? <Pill tone="na">{t('no value')}</Pill> : ev === 'ok' ? <Pill tone="ok">{t('normal')}</Pill> : <Pill tone={ev}>{LEVEL_LABEL[ev]}</Pill>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {subjects.length > 0 &&
        (hk ? (
          <HistoryPreview key={hk.key} r={r} hk={hk} unit={unit} subject={subject} />
        ) : (
          <Unavailable compact title={t('No history for this metric')} reason={t('Command Center does not store a time series for this value. The preview shows only the current value.')} />
        ))}
    </div>
  );
}

function HistoryPreview({ r, hk, unit, subject }: { r: MetricRule; hk: { key: string; scale: number }; unit: string; subject: string }) {
  const h = useHistory([hk.key], '24h', undefined, undefined, { [hk.key]: hk.scale });
  const pts = h.data[hk.key] ?? [];
  const sim = useMemo(() => simulate(r, pts, h.step), [r, pts, h.step]);
  const thresholds = [...(r.warn !== null ? [{ value: r.warn, tone: 'warn' as const }] : []), ...(r.crit !== null ? [{ value: r.crit, tone: 'crit' as const }] : [])];
  const now = Date.now();
  const total = sim.warn + sim.crit;
  const dataMax = Math.max(0, ...pts.map((p) => p[1] ?? 0));
  const want = Math.max(dataMax, r.warn ?? 0, r.crit ?? 0) * 1.1;
  const yMax = unit === '%' && want <= 110 ? 100 : niceMax(want);
  return (
    <div className="flex flex-col gap-2">
      <div className="label-micro">{t('Preview · {subject} · last 24 h', { subject })}</div>
      {h.loading && !pts.length ? (
        <Skeleton className="h-36" />
      ) : h.error ? (
        <p className="text-sm text-crit-fg">{t('History could not be loaded: {error}', { error: h.error })}</p>
      ) : !pts.some((p) => p[1] !== null) ? (
        <p className="text-sm text-fg-3">{t('No history data for {subject} in the last 24 h.', { subject })}</p>
      ) : (
        <>
          <div className="h-36">
            <TimeSeries
              series={[{ key: hk.key, name: subject, data: pts, color: 1, main: true }]}
              xMin={now - 86400e3}
              xMax={now}
              stepMs={h.step}
              format={(v) => fmtVal(v, unit)}
              thresholds={thresholds}
              yMax={yMax}
              ariaLabel={t('{subject} history over 24 hours with thresholds', { subject })}
            />
          </div>
          <p className="text-sm text-fg-1">
            {total === 0 ? t('Would not have fired in the last 24 h.') : tn(total, 'Would have fired once in the last 24 h{extra}.', 'Would have fired {n} times in the last 24 h{extra}.', { extra: sim.crit ? t(' ({n} of them critical)', { n: sim.crit }) : '' })}
          </p>
          {sim.spans.length > 0 && (
            <ul className="num flex flex-col gap-0.5 text-xs text-fg-3">
              {sim.spans.slice(0, 6).map(([a, b, l], i) => (
                <li key={i}>
                  <span style={{ color: `var(--cc-${l}-text)` }}>{LEVEL_LABEL[l]}</span> · {f.timeShort(a)}–{f.timeShort(b)} · {f.duration((b - a) / 1000)}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-fg-3">{t('Simulated from history values (resolution {res}); spikes shorter than the resolution are missing.', { res: f.duration(h.step / 1000) })}</p>
        </>
      )}
    </div>
  );
}
