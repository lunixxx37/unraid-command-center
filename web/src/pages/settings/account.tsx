// Account (change password, sign out) and sessions.
import { useState } from 'react';
import { LogOut, KeyRound } from 'lucide-react';
import { Panel, Button, Pill, Skeleton, ErrorState, EmptyState, DataTable, ConfirmDialog, Copyable, toast, type Column } from '@/components/ui';
import { api, ApiError, useAuth } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import * as f from '@/lib/format';
import { SettingRow } from './ui';
import { t, tn, useLocale, intlLocale } from '@/i18n';

/** Rough estimate, not a security guarantee. */
function strength(pw: string): { score: 0 | 1 | 2 | 3; label: string } {
  if (!pw) return { score: 0, label: '' };
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(pw)).length;
  if (pw.length >= 16 || (pw.length >= 12 && classes >= 3)) return { score: 3, label: t('strong') };
  if (pw.length >= 10 && classes >= 2) return { score: 2, label: t('medium') };
  return { score: 1, label: t('weak') };
}

/** Day and month only, following the active locale. */
const dayMonth = (ts: number) => new Intl.DateTimeFormat(intlLocale(), { day: '2-digit', month: '2-digit' }).format(ts);

export function Account() {
  const user = useAuth((s) => s.user);
  const [oldPw, setOld] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  useLocale();
  const st = strength(pw);
  const mismatch = pw2.length > 0 && pw !== pw2;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPw || !pw || pw !== pw2) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post('/auth/password', { oldPassword: oldPw, newPassword: pw });
      toast({ tone: 'ok', title: t('Password changed') });
      setOld('');
      setPw('');
      setPw2('');
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };
  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch { /* session is gone anyway */ }
    useAuth.getState().set({ user: null, csrf: null });
  };
  return (
    <>
      <Panel title={t('Account')}>
        <SettingRow name={t('Username')} hint={t('The only account of Command Center')}>
          <span className="num text-sm text-fg-1">{user ?? '–'}</span>
        </SettingRow>
        <SettingRow name={t('Sign out')} hint={t('Ends this session in this browser')}>
          <Button size="sm" icon={<LogOut />} onClick={() => setConfirmLogout(true)}>{t('Sign out')}</Button>
        </SettingRow>
      </Panel>
      <Panel title={t('Change password')}>
        <form className="flex max-w-[26rem] flex-col gap-3" onSubmit={submit} autoComplete="off">
          <input type="text" name="username" autoComplete="username" value={user ?? ''} readOnly hidden />
          <label className="flex flex-col gap-1.5">
            <span className="label-micro">{t('Current password')}</span>
            <input className="cc-input" type="password" autoComplete="current-password" value={oldPw} onChange={(e) => setOld(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label-micro">{t('New password')}</span>
            <input className="cc-input" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            {pw && (
              <span className="flex items-center gap-2 text-xs text-fg-3">
                <span className="flex flex-1 gap-1" aria-hidden>
                  {[1, 2, 3].map((i) => (
                    <span key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= st.score ? (st.score === 1 ? 'var(--cc-crit)' : st.score === 2 ? 'var(--cc-warn)' : 'var(--cc-ok)') : 'var(--cc-bg-2)' }} />
                  ))}
                </span>
                <span>{t('Strength: {label}', { label: st.label })}</span>
              </span>
            )}
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label-micro">{t('Repeat new password')}</span>
            <input className="cc-input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} style={{ borderColor: mismatch ? 'var(--cc-crit-line)' : undefined }} />
            {mismatch && <span className="text-xs text-crit-fg">{t('The entries do not match.')}</span>}
          </label>
          {err && <p className="text-sm text-crit-fg">{err}</p>}
          <div>
            <Button type="submit" variant="primary" icon={<KeyRound />} disabled={busy || !oldPw || !pw || pw !== pw2}>
              {busy ? t('Changing …') : t('Change password')}
            </Button>
          </div>
        </form>
      </Panel>
      <ConfirmDialog open={confirmLogout} onClose={() => setConfirmLogout(false)} onConfirm={logout} title={t('Sign out?')} actionLabel={t('Sign out')} danger={false}>
        {t('The session in this browser will be ended. Other sessions stay signed in.')}
      </ConfirmDialog>
    </>
  );
}

interface Session { id: string; created: number; lastSeen: number; expires: number; ip: string | null; ua: string | null; current: boolean }

function parseUa(ua: string | null): { browser: string; os: string } {
  if (!ua) return { browser: '–', os: '–' };
  const browser = /curl\/([\d.]+)/.exec(ua)?.[0] ?? (/Claude\//.test(ua) ? t('Claude app') : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ua.split(/[ /]/)[0]);
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '–';
  return { browser, os };
}

export function Sessions() {
  const { data, error, reload } = useApi<Session[]>('/auth/sessions', { refreshMs: 30000 });
  const [confirm, setConfirm] = useState<{ ids: string[]; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useLocale();
  const revoke = async (ids: string[]) => {
    setBusy(true);
    try {
      for (const id of ids) await api.del(`/auth/sessions/${encodeURIComponent(id)}`);
      toast({ tone: 'ok', title: tn(ids.length, 'Session signed out', '{n} sessions signed out') });
    } catch (e) {
      toast({ tone: 'crit', title: t('Sign-out failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(false);
      setConfirm(null);
      reload();
    }
  };
  const cols: Column<Session>[] = [
    {
      key: 'dev', header: t('Device · Browser'), mobile: 'primary',
      cell: (s) => {
        const u = parseUa(s.ua);
        return <span className="text-fg-1">{[u.os, u.browser].filter((x) => x !== '–').join(' · ') || '–'}</span>;
      },
      title: (s) => s.ua ?? undefined,
    },
    { key: 'ip', header: t('IP'), width: '8.5rem', cell: (s) => (s.ip ? <Copyable value={s.ip} /> : '–') },
    { key: 'created', header: t('Signed in'), width: '7.5rem', sort: (s) => s.created, cell: (s) => <span className="num">{f.dateTime(s.created)}</span> },
    { key: 'seen', header: t('Last active'), width: '7rem', sort: (s) => s.lastSeen, cell: (s) => <span className="num">{f.relative(s.lastSeen)}</span>, mobile: 'primary' },
    { key: 'exp', header: t('Expires'), width: '6rem', sort: (s) => s.expires, cell: (s) => <span className="num">{dayMonth(s.expires)}</span>, title: (s) => f.dateTime(s.expires) },
    {
      key: 'act', header: '', width: '7.5rem',
      cell: (s) => (s.current ? <Pill tone="info" icon={false} tip={t('Sign out under Account')}>{t('this session')}</Pill> : <Button size="sm" variant="tertiary" disabled={busy} onClick={() => setConfirm({ ids: [s.id], label: t('{browser} from {ip}', { browser: parseUa(s.ua).browser, ip: s.ip ?? t('unknown') }) })}>{t('Sign out')}</Button>),
    },
  ];
  const others = (data ?? []).filter((s) => !s.current);
  return (
    <>
      <Panel
        title={t('Sessions')}
        meta={data ? t('{n} active', { n: data.length }) : undefined}
        flush
        actions={others.length > 0 ? <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirm({ ids: others.map((s) => s.id), label: tn(others.length, '{n} other session', '{n} other sessions') })}>{t('Sign out all others')}</Button> : undefined}
      >
        {error && !data ? (
          <div className="p-4"><ErrorState reason={t('The sessions could not be loaded.')} detail={error.message} onRetry={reload} /></div>
        ) : !data ? (
          <div className="p-4"><Skeleton lines={3} /></div>
        ) : (
          <DataTable rows={data} columns={cols} rowKey={(s) => s.id} initialSort={{ key: 'seen', dir: 'desc' }} empty={<EmptyState title={t('No sessions')} />} />
        )}
      </Panel>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={() => confirm && revoke(confirm.ids)} title={t('Sign out session?')} actionLabel={t('Sign out')} busy={busy}>
        {t('{label} will be signed out and will need to sign in again.', { label: confirm?.label ?? '' })}
      </ConfirmDialog>
    </>
  );
}
