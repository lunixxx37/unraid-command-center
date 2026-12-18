// Sign-in and first-run setup (DESIGN §7.14).
import { useEffect, useState, type ReactNode } from 'react';
import { Eye, EyeOff, CircleCheck, OctagonAlert, Copy } from 'lucide-react';
import { api, ApiError, useAuth, loadAuth } from '@/lib/api';
import { Button } from '@/components/ui';
import { Signet } from './Signet';
import { t } from '@/i18n';

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="raster flex min-h-dvh items-start justify-center px-5 pt-[15vh] sm:items-center sm:pt-0" style={{ backgroundColor: 'var(--cc-bg-0)' }}>
      <div className="pointer-events-none fixed inset-x-0 top-0 h-[40vh]" style={{ background: 'radial-gradient(40rem 20rem at 50% 0%, var(--cc-ambient-1), transparent 70%)' }} />
      <div className="relative w-full max-w-[26rem] sm:rounded-[var(--cc-radius-xl)] sm:border sm:border-line-1 sm:bg-surface-1 sm:p-8 sm:shadow-dialog" style={{ animation: 'cc-dialog-in var(--cc-dur-3) var(--cc-ease-out)' }}>
        {children}
      </div>
    </div>
  );
}

function Input({ label, error, type = 'text', value, onChange, autoComplete, mono, autoFocus }: { label: string; error?: boolean; type?: string; value: string; onChange: (v: string) => void; autoComplete?: string; mono?: boolean; autoFocus?: boolean }) {
  const [show, setShow] = useState(false);
  const pw = type === 'password';
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs text-fg-2">{label}</span>
      <span className="relative">
        <input className={`cc-input h-10 ${mono ? 'num tracking-wider' : ''} ${pw ? 'pr-10' : ''}`} style={error ? { borderColor: 'var(--cc-crit-line)' } : undefined} type={pw && show ? 'text' : type} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} spellCheck={false} />
        {pw && (
          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-fg-3 hover:text-fg-1" onClick={() => setShow(!show)} aria-label={show ? t('Hide password') : t('Show password')}>
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </span>
    </label>
  );
}

function Brand({ sub }: { sub: ReactNode }) {
  return (
    <div className="mb-7 flex flex-col items-center text-center">
      <Signet className="mb-3 size-10" />
      <div className="text-lg font-semibold tracking-tight text-fg-1">Unraid Command Center</div>
      <div className="num mt-1 text-sm text-fg-3">{sub}</div>
    </div>
  );
}

function Foot({ ok }: { ok: boolean }) {
  const version = useAuth((s) => s.version);
  return (
    <div className="mt-6 flex items-center justify-center gap-2 text-xs text-fg-3">
      <span>{version ? `v${version} · ` : ''}{t('Connection')}</span>
      <span className={`inline-flex items-center gap-1.5 ${ok ? '' : 'text-warn-fg'}`}>
        <span className="cc-dot" data-tone={ok ? 'ok' : 'warn'} /> {ok ? t('ok') : t('disconnected')}
      </span>
    </div>
  );
}

function useReachable() {
  const [ok, setOk] = useState(true);
  useEffect(() => {
    const check = () => fetch('/api/health').then((r) => setOk(r.ok)).catch(() => setOk(false));
    check();
    const t = setInterval(check, 10000);
    return () => clearInterval(t);
  }, []);
  return ok;
}

export function Login() {
  const server = useAuth((s) => s.server);
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [remember, setRemember] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const ok = useReachable();
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ user: string; csrf: string }>('/auth/login', { username: user, password: pw, remember });
      useAuth.getState().set({ user: r.user, csrf: r.csrf });
    } catch (x) {
      const ex = x as ApiError;
      if (ex.status === 429) {
        const m = /(\d+) s/.exec(ex.message);
        setWait(m ? Number(m[1]) : 60);
        setErr(t('Too many attempts.'));
      } else setErr(ex.status === 0 ? t('Server unreachable.') : t('Username or password is incorrect.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Brand sub={`${server ?? 'Unraid'} · ${t('Sign in')}`} />
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Input label={t('Username')} value={user} onChange={setUser} autoComplete="username" error={!!err} autoFocus />
        <Input label={t('Password')} type="password" value={pw} onChange={setPw} autoComplete="current-password" error={!!err} />
        {err && (
          <p className="flex items-center gap-1.5 text-xs text-crit-fg" role="alert">
            <OctagonAlert className="size-3.5" /> {err} {wait > 0 && t('Please wait {s} s.', { s: wait })}
          </p>
        )}
        <Button variant="primary" className="h-10" disabled={!ok || busy || wait > 0 || !user || !pw} type="submit">
          {t('Sign in')}
        </Button>
        <label className="flex items-center gap-2 text-sm text-fg-2">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="accent-[var(--cc-accent)]" /> {t('Keep me signed in (30 days)')}
        </label>
      </form>
      <Foot ok={ok} />
    </Card>
  );
}

function strength(pw: string): number {
  let s = 0;
  if (pw.length >= 12) s++;
  if (pw.length >= 16) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^\w]/.test(pw)) s++;
  return Math.min(4, s);
}

export function Setup() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [token, setToken] = useState('');
  const [user, setUser] = useState('admin');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ok = useReachable();
  const cmd = 'docker logs cc-app 2>&1 | grep -i "setup token"';
  const checkToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.post('/auth/setup/check', { token: token.trim() });
      setStep(2);
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const finish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setErr(t('The passwords do not match.'));
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ user: string; csrf: string }>('/auth/setup', { token: token.trim(), username: user, password: pw });
      setStep(3);
      setTimeout(() => {
        useAuth.getState().set({ user: r.user, csrf: r.csrf, setup: false });
        void loadAuth();
      }, 2000);
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const s = strength(pw);
  return (
    <Card>
      <div className="label-micro mb-4 text-center">{t('First-run setup · step {n} of 2', { n: Math.min(step, 2) })}</div>
      <Brand sub={t('Setup')} />
      <div className="mb-6 grid grid-cols-2 gap-1">
        {[1, 2].map((i) => <span key={i} className="h-1 rounded-full" style={{ background: step >= i ? 'var(--cc-accent)' : 'var(--cc-bg-2)' }} />)}
      </div>
      {step === 1 && (
        <form className="flex flex-col gap-4" onSubmit={checkToken}>
          <Input label={t('Setup token')} value={token} onChange={setToken} mono error={!!err} autoFocus />
          <div className="text-xs text-fg-3">
            {t('The token is printed once in the container log:')}
            <div className="mt-2 flex items-center gap-2 rounded-[var(--cc-radius-md)] bg-bg-2 px-3 py-2">
              <code className="num flex-1 truncate text-fg-2">{cmd}</code>
              <button type="button" className="cc-iconbtn" aria-label={t('Copy command')} onClick={() => navigator.clipboard?.writeText(cmd)}><Copy /></button>
            </div>
          </div>
          {err && <p className="flex items-start gap-1.5 text-xs text-crit-fg" role="alert"><OctagonAlert className="mt-px size-3.5 flex-none" /> {err}</p>}
          <Button variant="primary" className="h-10" disabled={!ok || busy || token.trim().length < 10} type="submit">{t('Continue')}</Button>
        </form>
      )}
      {step === 2 && (
        <form className="flex flex-col gap-4" onSubmit={finish}>
          <Input label={t('Username')} value={user} onChange={setUser} autoComplete="username" autoFocus />
          <Input label={t('Password (at least 12 characters)')} type="password" value={pw} onChange={setPw} autoComplete="new-password" />
          <div className="grid grid-cols-4 gap-1" aria-label={t('Password strength {s} of 4', { s })}>
            {[1, 2, 3, 4].map((i) => <span key={i} className="h-1 rounded-full" style={{ background: s >= i ? (s <= 1 ? 'var(--cc-crit)' : s === 2 ? 'var(--cc-warn)' : 'var(--cc-ok)') : 'var(--cc-bg-2)' }} />)}
          </div>
          <Input label={t('Repeat password')} type="password" value={pw2} onChange={setPw2} autoComplete="new-password" error={!!pw2 && pw !== pw2} />
          {err && <p className="flex items-start gap-1.5 text-xs text-crit-fg" role="alert"><OctagonAlert className="mt-px size-3.5 flex-none" /> {err}</p>}
          <Button variant="primary" className="h-10" disabled={!ok || busy || pw.length < 12 || pw !== pw2 || user.length < 3} type="submit">{t('Finish setup')}</Button>
        </form>
      )}
      {step === 3 && (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <CircleCheck className="size-8 text-ok-fg" />
          <div className="text-base font-medium text-fg-1">{t('Setup complete')}</div>
          <div className="text-sm text-fg-3">{t('Redirecting …')}</div>
        </div>
      )}
      <Foot ok={ok} />
    </Card>
  );
}
