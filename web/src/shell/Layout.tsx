// App shell: status bar, sidebar/bottom bar, connection banner, content, keyboard shortcuts, kiosk mode.
import { Suspense, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { WifiOff, CircleCheck } from 'lucide-react';
import { Statusbar } from './Statusbar';
import { Sidebar, BottomBar } from './Sidebar';
import { Palette, openPalette } from './Palette';
import { ALL_NAV } from './nav';
import { useLiveMeta, reconnectNow, setPaused, useNowCoarse, connect, disconnect } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import { usePrefs, resolvedTheme } from '@/lib/prefs';
import { Toasts, Dialog, Kbd, Skeleton } from '@/components/ui';
import * as f from '@/lib/format';
import { t } from '@/i18n';

function ConnectionBanner() {
  const m = useLiveMeta();
  const now = useNowCoarse();
  const [showOk, setShowOk] = useState(false);
  useEffect(() => {
    if (m.reconnectedAt) {
      setShowOk(true);
      const t = setTimeout(() => setShowOk(false), 2000);
      return () => clearTimeout(t);
    }
  }, [m.reconnectedAt]);
  if (m.state === 'closed' && m.disconnectedSince) {
    const long = now - m.disconnectedSince > 60000;
    const tone = long ? 'crit' : 'warn';
    return (
      <div className="cc-float mb-3 flex h-9 items-center gap-2.5 rounded-[var(--cc-radius-md)] px-3 text-sm" style={{ background: `var(--cc-${tone}-bg)`, boxShadow: `inset 0 0 0 1px var(--cc-${tone}-line)`, color: `var(--cc-${tone}-text)` }} role="status" aria-live="polite">
        <WifiOff className="size-4" />
        <span className="truncate">
          {t('Disconnected from the server · retrying in {s} s · last data {time}', { s: Math.max(0, Math.ceil(((m.retryAt ?? now) - now) / 1000)), time: f.time(m.lastMessage) })}
        </span>
        <button className="cc-btn ml-auto" data-size="sm" onClick={reconnectNow}>{t('Reconnect now')}</button>
      </div>
    );
  }
  if (showOk)
    return (
      <div className="mb-3 flex h-9 items-center gap-2.5 rounded-[var(--cc-radius-md)] px-3 text-sm text-ok-fg" style={{ background: 'var(--cc-ok-bg)', boxShadow: 'inset 0 0 0 1px var(--cc-ok-line)' }} role="status">
        <CircleCheck className="size-4" /> {t('Reconnected')}
      </div>
    );
  return null;
}

const SHORTCUTS = (): [string, string][] => [
  [t('Ctrl K'), t('Command palette')], ['1 … 9, 0', t('Areas Overview … Security')], ['A · S · ,', 'Alerts · Services · Settings'], ['/', t('Page search')], [t('Ctrl B'), t('Collapse/expand sidebar')],
  ['P', t('Pause / resume live updates')], ['T', t('Toggle theme')], ['F', t('Kiosk mode')], ['E', t('Edit layout (Overview)')], ['Esc', t('Close')], ['?', t('This overview')],
];

export function Layout() {
  const prefs = usePrefs();
  const nav = useNavigate();
  const loc = useLocation();
  const wide = useMedia('(min-width: 1440px)');
  const desktop = useMedia('(min-width: 1024px)');
  const collapsed = prefs.sidebarCollapsed ?? !wide;
  const [help, setHelp] = useState(false);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    connect();
    return () => disconnect();
  }, []);

  // keyboard shortcuts (not while typing in a field)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openPalette();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        prefs.set({ sidebarCollapsed: !collapsed });
        return;
      }
      if (tgt instanceof HTMLInputElement || tgt instanceof HTMLTextAreaElement || tgt instanceof HTMLSelectElement || tgt.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      const n = ALL_NAV.find((x) => x.key === k);
      if (n) {
        e.preventDefault();
        nav(n.path);
      } else if (k === 'p') setPaused(useLiveMeta.getState().state !== 'paused');
      else if (k === 't') prefs.set({ theme: resolvedTheme() === 'dark' ? 'light' : 'dark' });
      else if (k === 'f') prefs.set({ kiosk: !prefs.kiosk });
      else if (e.key === '?') setHelp(true);
      else if (e.key === 'Escape' && prefs.kiosk) prefs.set({ kiosk: false });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [collapsed, prefs, nav]);

  // kiosk: hide the cursor after 5 s idle, burn-in protection (2 px shift every 10 min), wake lock
  useEffect(() => {
    if (!prefs.kiosk) return;
    let t: ReturnType<typeof setTimeout>;
    const move = () => {
      document.body.style.cursor = '';
      clearTimeout(t);
      t = setTimeout(() => (document.body.style.cursor = 'none'), 5000);
    };
    window.addEventListener('mousemove', move);
    move();
    let step = 0;
    const shift = setInterval(() => {
      step = (step + 1) % 4;
      const [x, y] = [[0, 0], [2, 0], [2, 2], [0, 2]][step];
      if (mainRef.current) mainRef.current.style.transform = `translate(${x}px, ${y}px)`;
    }, 600000);
    let lock: any = null;
    (navigator as any).wakeLock?.request?.('screen').then((l: any) => (lock = l)).catch(() => {});
    return () => {
      window.removeEventListener('mousemove', move);
      clearTimeout(t);
      clearInterval(shift);
      document.body.style.cursor = '';
      lock?.release?.();
    };
  }, [prefs.kiosk]);

  useEffect(() => {
    mainRef.current?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [loc.pathname]);

  const sidebarW = collapsed ? 'var(--cc-sidebar-w-collapsed)' : 'var(--cc-sidebar-w)';
  return (
    <div className="raster min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-palette focus:rounded focus:bg-surface-3 focus:px-3 focus:py-2">{t('Skip to content')}</a>
      <Statusbar sidebarW={sidebarW} />
      <div className="flex">
        {desktop && !prefs.kiosk && <Sidebar collapsed={collapsed} />}
        <main id="main" ref={mainRef} className="min-w-0 flex-1 px-[var(--cc-page-pad)] pb-[calc(var(--cc-page-pad)+var(--cc-bottombar-h))] pt-3 lg:pb-[var(--cc-page-pad)]" style={{ paddingBottom: desktop ? undefined : 'calc(var(--cc-bottombar-h) + 1rem)' }}>
          <ConnectionBanner />
          <Suspense fallback={<Skeleton className="h-64" />}>
            <div key={loc.pathname}>
              <Outlet />
            </div>
          </Suspense>
        </main>
      </div>
      {!desktop && !prefs.kiosk && <BottomBar />}
      <Palette />
      <Toasts />
      <Dialog open={help} onClose={() => setHelp(false)} title={t('Keyboard shortcuts')}>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2">
          {SHORTCUTS().map(([k, v]) => (
            <div key={k} className="contents">
              <dt><Kbd>{k}</Kbd></dt>
              <dd className="text-fg-2">{v}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </div>
  );
}
