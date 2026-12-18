// Container actions with confirmation (DESIGN §10.4): start without asking, stop/restart with a dialog,
// protected containers require typing the name, result shown as a toast with the duration.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { OctagonAlert } from 'lucide-react';
import { ConfirmDialog, Skeleton, toast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container } from '@/shell/types';
import { actionBusy, actionDone, actionFailed, actionVerb, criticalReason, findDependencies, type Action, type Dependency } from './model';

interface Ctx {
  busy: Record<string, Action>;
  run: (c: Container, a: Action) => void;
  /** Confirmation dialog is open (Esc should close only the dialog, not the drawer below it) */
  dialogOpen: boolean;
}
const ActionCtx = createContext<Ctx>({ busy: {}, run: () => {}, dialogOpen: false });
export const useActions = () => useContext(ActionCtx);

interface ProxyHost { domains: string[]; container: string | null }

const secs = (ms: number) => `${f.dec(ms / 1000, 1)}${f.NNBSP}s`;

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new ApiError(0, t('No response after {s} s', { s: ms / 1000 }))), ms)));
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function ActionProvider({ containers, children }: { containers: Container[]; children: ReactNode }) {
  const [busy, setBusy] = useState<Record<string, Action>>({});
  const [pending, setPending] = useState<{ c: Container; a: Action } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const all = useRef(containers);
  all.current = containers;

  const exec = useCallback(async (c: Container, a: Action) => {
    setBusy((b) => ({ ...b, [c.id]: a }));
    setError(null);
    const t0 = performance.now();
    try {
      const r = await withTimeout(api.post<{ ok: boolean; ms: number }>(`/docker/containers/${c.id}/${a}`, c.protected && a !== 'start' ? { confirmName: c.name } : {}), 30000);
      const ms = r?.ms ?? performance.now() - t0;
      toast({ tone: 'ok', title: actionDone(a, c.name), detail: a === 'stop' ? secs(ms) : t('running again · {time}', { time: secs(ms) }) });
      setPending(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ tone: 'crit', title: actionFailed(a), detail: msg });
      setError(msg);
    } finally {
      setBusy((b) => {
        const n = { ...b };
        delete n[c.id];
        return n;
      });
    }
  }, []);

  const run = useCallback(
    (c: Container, a: Action) => {
      if (a === 'start') void exec(c, a);
      else {
        setError(null);
        setPending({ c, a });
      }
    },
    [exec],
  );

  const value = useMemo(() => ({ busy, run, dialogOpen: !!pending }), [busy, run, pending]);
  return (
    <ActionCtx.Provider value={value}>
      {children}
      {pending && <ActionDialog c={pending.c} a={pending.a} all={all.current} busy={!!busy[pending.c.id]} error={error} onClose={() => !busy[pending.c.id] && setPending(null)} onConfirm={() => exec(pending.c, pending.a)} />}
    </ActionCtx.Provider>
  );
}

function ActionDialog({ c, a, all, busy, error, onClose, onConfirm }: { c: Container; a: Action; all: Container[]; busy: boolean; error: string | null; onClose: () => void; onConfirm: () => void }) {
  const services = useTopic<{ proxyHosts?: ProxyHost[] }>('services');
  const [conns, setConns] = useState<number | null | undefined>(undefined);
  const [deps, setDeps] = useState<Dependency[] | null>(null);
  useEffect(() => {
    let live = true;
    api
      .get<{ conns: { owner: string; state: string }[] }>('/network/connections')
      .then((r) => live && setConns(r.conns.filter((x) => x.owner === c.name && x.state === 'ESTABLISHED').length))
      .catch(() => live && setConns(null));
    findDependencies(c, all)
      .then((d) => live && setDeps(d))
      .catch(() => live && setDeps([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id]);

  const domains = useMemo(() => [...new Set((services.data?.proxyHosts ?? []).filter((h) => h.container === c.name).flatMap((h) => h.domains))], [services.data, c.name]);
  const loading = conns === undefined || deps === null;
  const uptime = c.state === 'running' && c.startedAt ? f.duration((Date.now() - c.startedAt) / 1000) : null;

  const facts: [ReactNode, ReactNode][] = [];
  if (domains.length) facts.push([domains.length === 1 ? 'Proxy host' : 'Proxy hosts', <span className="flex flex-col">{domains.map((d) => <span key={d}>{d}</span>)}</span>]);
  if (conns) facts.push([t('Active connections'), f.count(conns)]);
  if (conns === null) facts.push([t('Active connections'), <span className="text-fg-3">{t('unavailable')}</span>]);
  for (const d of deps ?? [])
    facts.push([
      d.dir === 'uses' ? t('Uses') : d.dir === 'usedBy' ? t('Used by') : t('Same project'),
      <span>
        {d.other} <span className="text-fg-3">· {d.via}</span>
      </span>,
    ]);
  if (!loading && !domains.length && !conns && !(deps ?? []).length) facts.push([t('Dependencies'), t('No proxy hosts, no active connections')]);
  if (uptime) facts.push([t('Running for'), uptime]);

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={onConfirm}
      title={a === 'stop' ? t('Stop container “{name}”?', { name: c.name }) : t('Restart container “{name}”?', { name: c.name })}
      actionLabel={busy ? actionBusy(a) : actionVerb(a)}
      busy={busy}
      requireText={c.protected ? c.name : undefined}
      facts={loading ? undefined : facts}
    >
      <p>{a === 'stop' ? t('The service will be unavailable afterwards.') : t('The service will be unavailable for a few seconds.')}</p>
      {loading && <Skeleton lines={3} className="mt-3 rounded-[var(--cc-radius-md)] bg-bg-2 px-3 py-2.5" />}
      {c.protected && (
        <p className="mt-3 flex items-start gap-2 rounded-[var(--cc-radius-md)] border border-crit-line bg-crit-bg px-3 py-2 text-crit-fg">
          <OctagonAlert className="mt-0.5 size-3.5 flex-none" aria-hidden />
          <span>
            {t('Protected container.')} {criticalReason()}
          </span>
        </p>
      )}
      {error && (
        <p className="mt-3 text-crit-fg" role="alert">
          {actionFailed(a)}
          <span className="num mt-0.5 block text-xs text-fg-3">{error}</span>
        </p>
      )}
    </ConfirmDialog>
  );
}
