// Sidebar (DESIGN §5.3) and mobile bottom bar.
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { PanelLeftClose, PanelLeftOpen, MoreHorizontal, X } from 'lucide-react';
import { NAV, SETTINGS_NAV, ALL_NAV, type NavItem } from './nav';
import { useTopic } from '@/lib/live';
import { useApi } from '@/lib/hooks';
import { usePrefs } from '@/lib/prefs';
import { useShell } from './shellStore';
import { Tip, Count } from '@/components/ui';
import type { StatusBar } from './types';
import { t } from '@/i18n';

function AlertCount({ collapsed }: { collapsed: boolean }) {
  const { data } = useTopic<StatusBar>('status');
  if (!data) return null;
  const n = data.alerts.crit || data.alerts.warn;
  if (!n) return null;
  const tone = data.alerts.crit ? 'crit' : 'warn';
  return collapsed ? <span className="absolute right-2 top-1.5 size-2 rounded-full" style={{ background: `var(--cc-${tone})` }} /> : <Count n={n} tone={tone} />;
}

/** Badge slot of a nav entry (Custom Dashboard spec §2.1): a 6 px accent dot, e.g. "unsaved draft". */
function useNavBadge(path: string) {
  const badge = useShell((s) => s.navBadges[path] ?? null);
  const tip = useShell((s) => s.navBadgeTips[path]);
  return { badge, tip: badge ? tip || t('Unsaved draft') : undefined };
}

function BadgeDot({ tip, className = '' }: { tip: string; className?: string }) {
  return (
    <span className={`size-1.5 flex-none rounded-full bg-accent ${className}`}>
      <span className="sr-only">{tip}</span>
    </span>
  );
}

function Item({ it, collapsed }: { it: NavItem; collapsed: boolean }) {
  const Icon = it.icon;
  const { badge, tip } = useNavBadge(it.path);
  const link = (
    <NavLink
      to={it.path}
      end={it.path === '/'}
      className={({ isActive }) =>
        `relative flex h-9 items-center gap-3 rounded-[var(--cc-radius-md)] px-2.5 text-base transition-colors ${collapsed ? 'justify-center' : ''} ${isActive ? 'bg-surface-2 text-fg-1 shadow-[inset_0_0_0_1px_var(--cc-line-1)]' : 'text-fg-2 hover:bg-surface-2 hover:text-fg-1'}`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute -left-3 top-1.5 bottom-1.5 w-0.5 rounded-full bg-accent" />}
          <Icon className="size-[1.125rem]" style={{ color: isActive ? 'var(--cc-accent)' : undefined }} />
          {!collapsed && <span className="flex-1 truncate">{it.label}</span>}
          {badge === 'dot' && tip && (collapsed ? <BadgeDot tip={tip} className="absolute right-2 top-1.5" /> : <Tip content={tip}><span className="flex p-1"><BadgeDot tip={tip} /></span></Tip>)}
          {it.path === '/alerts' ? <AlertCount collapsed={collapsed} /> : !collapsed && <span className="num text-2xs text-fg-4">{it.key.toUpperCase()}</span>}
        </>
      )}
    </NavLink>
  );
  return collapsed ? <Tip content={`${it.label} · ${it.key.toUpperCase()}${tip ? ` · ${tip}` : ''}`} placement="right">{link}</Tip> : link;
}

function SourcesTile({ collapsed }: { collapsed: boolean }) {
  const nav = useNavigate();
  const { data } = useApi<{ state: string }[]>('/sources', { refreshMs: 30000 });
  if (!data) return null;
  const active = data.filter((s) => s.state === 'ok' || s.state === 'degraded').length;
  const segs = data.map((s) => s.state);
  if (collapsed) return null;
  return (
    <button className="cc-panel-inset mb-2 w-full px-3 py-2.5 text-left hover:border-line-3" onClick={() => nav('/settings?tab=sources')}>
      <div className="flex items-center justify-between">
        <span className="label-micro">{t('Data sources')}</span>
        <span className="num text-xs text-fg-1">{active} / {data.length}</span>
      </div>
      <div className="mt-2 flex gap-[2px]">
        {segs.map((s, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-[1px] ${s === 'unavailable' ? 'hatch-strong' : ''}`} style={{ background: s === 'ok' ? 'var(--cc-ok)' : s === 'degraded' || s === 'stale' ? 'var(--cc-warn)' : s === 'error' ? 'var(--cc-crit)' : s === 'unavailable' ? undefined : 'var(--cc-off-bg)', boxShadow: s === 'unavailable' ? 'inset 0 0 0 1px var(--cc-line-2)' : undefined }} />
        ))}
      </div>
    </button>
  );
}

export function Sidebar({ collapsed }: { collapsed: boolean }) {
  const set = usePrefs((s) => s.set);
  const groups = [0, 1, 2, 3].map((g) => NAV.filter((n) => n.group === g));
  return (
    <nav className="cc-float sticky top-[var(--cc-statusbar-h)] z-sidebar flex h-[calc(100dvh-var(--cc-statusbar-h))] flex-none flex-col border-r border-line-1 px-3 py-2" style={{ width: collapsed ? 'var(--cc-sidebar-w-collapsed)' : 'var(--cc-sidebar-w)' }} aria-label={t('Main navigation')}>
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden">
        {groups.map((g, i) => (
          <div key={i} className={`flex flex-col gap-0.5 ${i ? 'mt-1.5 border-t border-line-1 pt-1.5' : ''}`}>
            {g.map((it) => <Item key={it.path} it={it} collapsed={collapsed} />)}
          </div>
        ))}
      </div>
      <div className="border-t border-line-1 pt-2">
        <SourcesTile collapsed={collapsed} />
        <Item it={SETTINGS_NAV} collapsed={collapsed} />
        <button className={`mt-1 flex h-8 w-full items-center gap-3 rounded-[var(--cc-radius-md)] px-2.5 text-sm text-fg-3 hover:bg-surface-2 hover:text-fg-1 ${collapsed ? 'justify-center' : ''}`} onClick={() => {
            // like Ctrl+B: a dashboard's sidebar override is handled first and never touches the stored preference
            if (!useShell.getState().toggleSidebarOverride()) set({ sidebarCollapsed: !collapsed });
          }} aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}>
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          {!collapsed && <span>{t('Collapse')}</span>}
        </button>
      </div>
    </nav>
  );
}

/**
 * Sidebar override "Hidden" (Custom Dashboard spec §4): no sidebar in the flow; a 4 px strip at the left
 * edge shows it as an overlay while the pointer is over it.
 */
export function HiddenSidebar() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname, loc.search]);
  return (
    <>
      <div className="fixed bottom-0 left-0 z-sidebar w-1" style={{ top: 'var(--cc-statusbar-h)' }} onMouseEnter={() => setOpen(true)} aria-hidden="true" />
      {open && (
        <div className="fixed bottom-0 left-0 z-drawer shadow-dialog" style={{ top: 'var(--cc-statusbar-h)' }} onMouseLeave={() => setOpen(false)}>
          <Sidebar collapsed={false} />
        </div>
      )}
    </>
  );
}

function MoreTile({ it, onClose }: { it: NavItem; onClose: () => void }) {
  const Icon = it.icon;
  const { badge, tip } = useNavBadge(it.path);
  return (
    <NavLink to={it.path} end={it.path === '/'} onClick={onClose} className={({ isActive }) => `relative flex flex-col items-center gap-1.5 rounded-[var(--cc-radius-md)] border px-2 py-3 text-xs ${isActive ? 'border-line-accent bg-accent-bg text-accent-fg' : 'border-line-1 text-fg-2'}`}>
      <Icon className="size-5" />
      {it.label}
      {badge === 'dot' && tip && <BadgeDot tip={tip} className="absolute right-2 top-2" />}
    </NavLink>
  );
}

const BOTTOM = ['/', '/docker', '/alerts', '/logs'];
export function BottomBar() {
  const [more, setMore] = useState(false);
  const loc = useLocation();
  const items = BOTTOM.map((p) => ALL_NAV.find((n) => n.path === p)!);
  return (
    <>
      <nav className="cc-float fixed inset-x-0 bottom-0 z-sidebar flex h-[var(--cc-bottombar-h)] border-t border-line-1 pb-[env(safe-area-inset-bottom)]" aria-label={t('Main navigation')}>
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <NavLink key={it.path} to={it.path} end={it.path === '/'} className={({ isActive }) => `relative flex flex-1 flex-col items-center justify-center gap-1 text-2xs ${isActive ? 'text-fg-1' : 'text-fg-3'}`}>
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute top-0 h-0.5 w-6 rounded-full bg-accent" />}
                  <span className="relative">
                    <Icon className="size-5" style={{ color: isActive ? 'var(--cc-accent)' : undefined }} />
                    {it.path === '/alerts' && <AlertCount collapsed />}
                  </span>
                  {it.label}
                </>
              )}
            </NavLink>
          );
        })}
        <button className={`flex flex-1 flex-col items-center justify-center gap-1 text-2xs ${!BOTTOM.includes(loc.pathname) ? 'text-fg-1' : 'text-fg-3'}`} onClick={() => setMore(true)}>
          <MoreHorizontal className="size-5" /> {t('More')}
        </button>
      </nav>
      {more && (
        <div className="fixed inset-0 z-drawer" style={{ background: 'var(--cc-scrim)' }} onClick={() => setMore(false)}>
          <div className="cc-float-strong absolute inset-x-0 bottom-0 rounded-t-[var(--cc-radius-xl)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-dialog" onClick={(e) => e.stopPropagation()} style={{ animation: 'cc-sheet-in var(--cc-dur-3) var(--cc-ease-out)' }}>
            <div className="mb-3 flex items-center justify-between">
              <span className="label-micro">{t('Areas')}</span>
              <button className="cc-iconbtn" onClick={() => setMore(false)} aria-label={t('Close')}><X /></button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ALL_NAV.map((it) => (
                <MoreTile key={it.path} it={it} onClose={() => setMore(false)} />
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
