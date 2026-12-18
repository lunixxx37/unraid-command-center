// Detail view of a log row (DESIGN §6.12): wrapped message, all fields, context ±5, actions.
import { useEffect, useState, type ReactNode } from 'react';
import { Copy, EyeOff, Filter } from 'lucide-react';
import { Button, Drawer, ErrorState, Skeleton } from '@/components/ui';
import { api } from '@/lib/api';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { LogRow } from '@/shell/types';
import { AnomalyTag, highlight, LogItem, SevLabel } from './LogItem';
import { catLabel } from './model';

interface Resp { rows: LogRow[] }

export function LogDrawer({ id, known, terms, onClose, onOpen, onOnlySource, onHideSimilar }: { id: number; known: LogRow | undefined; terms: string[]; onClose: () => void; onOpen: (id: number) => void; onOnlySource: (r: LogRow) => void; onHideSimilar: (r: LogRow) => void }) {
  const [row, setRow] = useState<LogRow | null | undefined>(known);
  const [ctx, setCtx] = useState<{ before: LogRow[]; after: LogRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (known) setRow(known);
  }, [known]);
  useEffect(() => {
    let live = true;
    setErr(null);
    setCtx(null);
    if (!known) {
      setRow(undefined);
      api
        .get<Resp>(`/logs?before=${id + 1}&limit=1`)
        .then((r) => live && setRow(r.rows[0]?.id === id ? r.rows[0] : null))
        .catch((e) => live && setErr(e.message));
    }
    Promise.all([api.get<Resp>(`/logs?before=${id}&limit=5`), api.get<Resp>(`/logs?before=${id + 6}&limit=5`)])
      .then(([b, a]) => live && setCtx({ before: b.rows, after: a.rows.filter((r) => r.id > id) }))
      .catch(() => live && setCtx({ before: [], after: [] }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const copy = () => {
    if (!row) return;
    const text = `${new Date(row.ts).toISOString()} ${row.sev} ${row.app ?? row.source} ${row.message}`;
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const meta = row?.meta && typeof row.meta === 'object' ? Object.entries(row.meta).filter(([k]) => k !== 'anomaly' && k !== 'grouped') : [];

  return (
    <Drawer
      open
      onClose={onClose}
      title={row ? row.app ?? row.source : t('Entry {id}', { id })}
      status={row ? <SevLabel sev={row.sev} /> : undefined}
      actions={
        row ? (
          <Button size="sm" variant="tertiary" icon={<Copy />} onClick={copy}>
            {copied ? t('Copied') : t('Copy')}
          </Button>
        ) : undefined
      }
    >
      {err ? (
        <ErrorState title={t('Entry unavailable')} detail={err} />
      ) : row === undefined ? (
        <Skeleton lines={8} />
      ) : row === null ? (
        <ErrorState title={t('Entry no longer exists')} reason={t('The entry was probably removed by the retention policy.')} detail={`id ${id}`} />
      ) : (
        <div className="flex flex-col gap-5">
          <div className="rounded-[var(--cc-radius-md)] border border-line-1 bg-bg-2 p-3 font-mono text-sm leading-5 whitespace-pre-wrap break-all text-fg-1">
            <AnomalyTag r={row} />
            {highlight(row.message, terms)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<Filter />} onClick={() => onOnlySource(row)}>
              {t('Only this source')}
            </Button>
            <Button size="sm" icon={<EyeOff />} onClick={() => onHideSimilar(row)}>
              {t('Hide similar')}
            </Button>
          </div>
          <section>
            <h3 className="label-micro mb-2">{t('Fields')}</h3>
            <dl className="grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
              <Field k={t('Time')} v={<span className="num">{f.date(row.ts)} {f.time(row.ts)}</span>} />
              {row.count > 1 && <Field k={t('Count')} v={<span className="num">{f.times(row.count)} · {t('last {time}', { time: `${f.date(row.lastTs)} ${f.time(row.lastTs)}` })}</span>} />}
              <Field k={t('Severity')} v={<span className="num">{row.sev}</span>} />
              <Field k={t('Category')} v={catLabel(row.category)} />
              <Field k={t('Source')} v={<span className="num">{row.source}</span>} />
              <Field k="App" v={row.app ? <span className="num">{row.app}</span> : <span className="text-fg-4">–</span>} />
              {row.host && <Field k="Host" v={<span className="num">{row.host}</span>} />}
              {row.anomaly ? <Field k={t('Anomaly')} v={Array.isArray(row.meta?.anomaly) ? row.meta.anomaly.join(' · ') : t('unusual rate')} /> : null}
              {meta.map(([k, v]) => (
                <Field key={k} k={k} v={<span className="num break-all text-xs">{typeof v === 'string' ? v : JSON.stringify(v)}</span>} />
              ))}
              <Field k="ID" v={<span className="num text-fg-3">{row.id}</span>} />
            </dl>
            {row.count > 1 && <p className="mt-2 text-xs text-fg-3">{t('Identical messages are merged on the server; individual lines are not stored.')}</p>}
          </section>
          <section>
            <h3 className="label-micro mb-2">{t('Context · 5 entries before and after')}</h3>
            {!ctx ? (
              <Skeleton lines={6} />
            ) : (
              <div className="overflow-hidden rounded-[var(--cc-radius-md)] border border-line-1">
                {[...ctx.after].map((r) => (
                  <div key={r.id} className="h-[1.625rem] opacity-80">
                    <LogItem r={r} terms={[]} onClick={() => onOpen(r.id)} />
                  </div>
                ))}
                <div className="h-[1.625rem]">
                  <LogItem r={row} terms={[]} selected onClick={() => {}} />
                </div>
                {ctx.before.map((r) => (
                  <div key={r.id} className="h-[1.625rem] opacity-80">
                    <LogItem r={r} terms={[]} onClick={() => onOpen(r.id)} />
                  </div>
                ))}
                {!ctx.before.length && !ctx.after.length && <p className="p-3 text-sm text-fg-3">{t('No context available.')}</p>}
              </div>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}

function Field({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-fg-3">{k}</dt>
      <dd className="min-w-0 text-fg-1">{v}</dd>
    </div>
  );
}
