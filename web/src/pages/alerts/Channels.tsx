// Notification channels (DESIGN §7.11, §12.2): ntfy (never show the topic), Discord, Telegram, email.
// Secrets are only shown masked; "replace" sets a new value, "remove" sends an empty string.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Send, KeyRound } from 'lucide-react';
import { Panel, Pill, Button, Toggle, Segmented, Field, Skeleton, ErrorState, toast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import * as f from '@/lib/format';
import type { Alert } from '@/shell/types';
import type { Level } from './rules';
import { LEVEL_LABEL } from './rules';
import { t, useLocale } from '@/i18n';

interface Base { enabled: boolean; minLevel: Level; onResolve: boolean; configured: boolean | null }
export interface ChannelsResp {
  ntfy: Base & { source: string };
  discord: Base & { webhook: string | null };
  telegram: Base & { chatId: string; token: string | null };
  email: Base & { host: string; port: number; secure: boolean; user: string; from: string; to: string; password: string | null };
}
type Id = keyof ChannelsResp;

/** Last send result per channel from the alert history. */
function lastResults(history: Alert[] | undefined): Record<string, { ok: boolean; ts: number; text: string }> {
  const out: Record<string, { ok: boolean; ts: number; text: string }> = {};
  for (const a of history ?? []) {
    try {
      const n = a.notified ? JSON.parse(a.notified) : null;
      for (const phase of ['resolved', 'opened']) {
        const p = n?.[phase];
        if (!p?.result) continue;
        for (const [ch, v] of Object.entries(p.result as Record<string, string>)) {
          if (!out[ch] || out[ch].ts < p.ts) out[ch] = { ok: v === 'ok', ts: p.ts, text: v };
        }
      }
    } catch { /* ignore */ }
  }
  return out;
}

export function ChannelsTab({ history }: { history: Alert[] | undefined }) {
  const { data, error, initial, reload } = useApi<ChannelsResp>('/channels');
  const last = useMemo(() => lastResults(history), [history]);
  useLocale();
  if (error && !data) return <Panel title={t('Channels')}><ErrorState reason={t('The channel settings could not be loaded.')} detail={error.message} onRetry={reload} /></Panel>;
  if (initial || !data) return <div className="grid gap-[var(--cc-gap)] md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Panel key={i} title=" "><Skeleton lines={5} /></Panel>)}</div>;
  return (
    <div className="grid gap-[var(--cc-gap)] md:grid-cols-2 2xl:grid-cols-4">
      {(['ntfy', 'discord', 'telegram', 'email'] as Id[]).map((id) => (
        <ChannelCard key={id} id={id} cfg={data[id]} last={last[id]} onSaved={reload} />
      ))}
    </div>
  );
}

const title = (id: Id) => ({ ntfy: 'ntfy', discord: t('Discord webhook'), telegram: 'Telegram', email: t('Email (SMTP)') })[id];

function ChannelCard({ id, cfg, last, onSaved }: { id: Id; cfg: ChannelsResp[Id]; last?: { ok: boolean; ts: number; text: string }; onSaved: () => void }) {
  const [d, setD] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  useEffect(() => setD({}), [cfg]);
  const v = <K extends string>(k: K) => (k in d ? d[k] : (cfg as any)[k]);
  const set = (k: string, val: unknown) => setD((x) => ({ ...x, [k]: val }));
  const dirty = Object.keys(d).length > 0;

  const status: ReactNode =
    last && !last.ok ? (
      <Pill tone="crit" tip={`${f.dateTime(last.ts)} · ${last.text}`}>{t('Last send failed')}</Pill>
    ) : cfg.configured === null ? (
      <Pill tone="na" tip={t('The cc-agent did not respond.')}>{t('cannot be checked')}</Pill>
    ) : cfg.configured ? (
      <Pill tone="ok">{t('configured')}</Pill>
    ) : (
      <Pill tone="off">{t('not configured')}</Pill>
    );

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/channels', { [id]: d });
      toast({ tone: 'ok', title: t('{channel} saved', { channel: title(id) }) });
      onSaved();
    } catch (e) {
      toast({ tone: 'crit', title: t('Saving failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const r = await api.post<{ ok: boolean; error?: string }>(`/channels/${id}/test`);
      toast(r.ok ? { tone: 'ok', title: t('Test message sent via {channel}', { channel: title(id) }) } : { tone: 'crit', title: t('Test failed'), detail: r.error });
    } catch (e) {
      toast({ tone: 'crit', title: t('Test failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Panel
      title={title(id)}
      actions={status}
      footer={
        <div className="flex w-full items-center gap-2">
          <span className="truncate">{last ? (last.ok ? t('last sent {time}', { time: f.dateTime(last.ts) }) : t('last sent {time} · error', { time: f.dateTime(last.ts) })) : t('nothing sent via this channel yet')}</span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Toggle checked={!!v('enabled')} onChange={(x) => set('enabled', x)} label={t('active')} />
          <Toggle checked={!!v('onResolve')} onChange={(x) => set('onResolve', x)} label={t('Send all-clear')} />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-fg-3">{t('send from')}</span>
          <Segmented size="sm" label={t('Minimum level')} value={v('minLevel') as Level} onChange={(x) => set('minLevel', x)} options={[{ value: 'info', label: LEVEL_LABEL.info }, { value: 'warn', label: LEVEL_LABEL.warn }, { value: 'crit', label: LEVEL_LABEL.crit }]} />
        </div>

        {id === 'ntfy' && (
          <div className="flex flex-col gap-1 rounded-[var(--cc-radius-md)] bg-bg-2 px-3 py-2.5 text-sm">
            <span className="text-fg-1">{t('Uses the ntfy settings from Unraid')}</span>
            <span className="text-fg-3">{t('Topic: taken from Unraid (not visible).')}</span>
          </div>
        )}
        {id === 'discord' && <Secret label={t('Webhook URL')} masked={(cfg as ChannelsResp['discord']).webhook} value={d.webhook} onChange={(x) => set('webhook', x)} placeholder="https://discord.com/api/webhooks/…" />}
        {id === 'telegram' && (
          <>
            <Secret label={t('Bot token')} masked={(cfg as ChannelsResp['telegram']).token} value={d.token} onChange={(x) => set('token', x)} placeholder="123456:ABC…" />
            <Field label={t('Chat ID')}>
              <input className="cc-input num" value={v('chatId') ?? ''} onChange={(e) => set('chatId', e.target.value)} autoComplete="off" />
            </Field>
          </>
        )}
        {id === 'email' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
            <Field label={t('SMTP server')}>
              <input className="cc-input num" value={v('host') ?? ''} onChange={(e) => set('host', e.target.value)} autoComplete="off" />
            </Field>
            <Field label={t('Port')}>
              <input className="cc-input num" inputMode="numeric" value={v('port') ?? ''} onChange={(e) => set('port', Number(e.target.value) || '')} />
            </Field>
            <div className="sm:col-span-2">
              <Toggle checked={!!v('secure')} onChange={(x) => set('secure', x)} label={t('TLS from the start (port 465)')} />
            </div>
            <div className="sm:col-span-2">
              <Field label={t('User')}>
                <input className="cc-input" value={v('user') ?? ''} onChange={(e) => set('user', e.target.value)} autoComplete="off" />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Secret label={t('Password')} masked={(cfg as ChannelsResp['email']).password} value={d.password} onChange={(x) => set('password', x)} password />
            </div>
            <div className="sm:col-span-2">
              <Field label={t('Sender')} hint={t('empty: user')}>
                <input className="cc-input" value={v('from') ?? ''} onChange={(e) => set('from', e.target.value)} autoComplete="off" />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label={t('Recipients')} hint={t('separate multiple with commas')}>
                <input className="cc-input" value={v('to') ?? ''} onChange={(e) => set('to', e.target.value)} autoComplete="off" />
              </Field>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {dirty && <Button variant="tertiary" size="sm" onClick={() => setD({})}>{t('Discard')}</Button>}
          <Button size="sm" icon={<Send />} onClick={test} disabled={testing || dirty || !cfg.configured} title={dirty ? t('Save first') : !cfg.configured ? t('Channel is not configured') : undefined}>
            {testing ? t('Sending …') : t('Send test')}
          </Button>
          <Button size="sm" variant="primary" onClick={save} disabled={!dirty || busy}>{busy ? t('Saving …') : t('Save')}</Button>
        </div>
      </div>
    </Panel>
  );
}

/** Secret: stored value shown masked only; "replace" opens an input field, "remove" deletes it (empty string). */
function Secret({ label, masked, value, onChange, placeholder, password }: { label: string; masked: string | null; value: string | undefined; onChange: (v: string | undefined) => void; placeholder?: string; password?: boolean }) {
  const [mode, setMode] = useState<'view' | 'replace' | 'remove'>('view');
  useEffect(() => setMode('view'), [masked]);
  const cancel = () => {
    setMode('view');
    onChange(undefined);
  };
  const input = (
    <input className="cc-input num" type={password ? 'password' : 'text'} value={value ?? ''} placeholder={placeholder ?? t('not set')} onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)} autoComplete="new-password" spellCheck={false} />
  );
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-micro">{label}</span>
      {!masked ? (
        input
      ) : mode === 'replace' ? (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">{input}</div>
          <Button size="sm" variant="tertiary" onClick={cancel}>{t('Cancel')}</Button>
        </div>
      ) : mode === 'remove' ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-warn-fg">{t('will be removed on save')}</span>
          <Button size="sm" variant="tertiary" onClick={cancel}>{t('Cancel')}</Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <KeyRound className="size-3.5 text-fg-3" aria-hidden />
          <span className="num text-fg-2">{t('saved · {masked}', { masked })}</span>
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="tertiary" onClick={() => setMode('replace')}>{t('replace')}</Button>
            <Button size="sm" variant="tertiary" onClick={() => { setMode('remove'); onChange(''); }}>{t('remove')}</Button>
          </span>
        </div>
      )}
    </div>
  );
}
