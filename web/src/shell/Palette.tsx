// Command palette (DESIGN §6.22): Ctrl+K. Areas, containers, VMs, disks, services, actions.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { create } from 'zustand';
import { Search, Box, Monitor, HardDrive, CircleCheckBig, Sun, Maximize, Pause, RotateCw, LayoutTemplate, Plus, Presentation, type LucideIcon } from 'lucide-react';
import { ALL_NAV } from './nav';
import { getLatest, setPaused, useLiveMeta } from '@/lib/live';
import { usePrefs, resolvedTheme } from '@/lib/prefs';
import { Kbd, useModalRegistration } from '@/components/ui';
import { useSummaryStore } from '@/features/dashboards/summary';
import { requestPresentationFullscreen } from '@/features/dashboards/present/fullscreen';
import type { Container, Vm, StorageData, ServiceState } from './types';
import { t } from '@/i18n';

const usePalette = create<{ open: boolean; set: (o: boolean) => void }>((set) => ({ open: false, set: (o) => set({ open: o }) }));
export const openPalette = () => usePalette.getState().set(true);

interface Entry { id: string; label: string; kind: string; icon: LucideIcon; keys?: string; run: () => void; group: string }

export function Palette() {
  const open = usePalette((s) => s.open);
  const setOpen = usePalette((s) => s.set);
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const prefs = usePrefs();
  // the palette is modal: dashboard key handlers (spec §5.7 rule 1) stay quiet while it is open
  useModalRegistration(open);
  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      setTimeout(() => input.current?.focus(), 20);
    }
  }, [open]);
  const entries = useMemo<Entry[]>(() => {
    if (!open) return [];
    const close = (fn: () => void) => () => {
      setOpen(false);
      fn();
    };
    const out: Entry[] = ALL_NAV.map((n) => ({ id: n.path, label: n.label, kind: t('Area'), icon: n.icon, keys: n.key.toUpperCase(), group: 'areas', run: close(() => nav(n.path)) }));
    const docker = getLatest<{ containers: Container[] }>('docker')?.containers ?? [];
    for (const c of docker) {
      out.push({ id: `c:${c.id}`, label: c.name, kind: 'Container', icon: Box, group: 'containers', run: close(() => nav(`/docker?c=${encodeURIComponent(c.name)}`)) });
      if (!c.self) out.push({ id: `cr:${c.id}`, label: t('Restart {name}', { name: c.name }), kind: t('Action'), icon: RotateCw, group: 'actions', run: close(() => nav(`/docker?c=${encodeURIComponent(c.name)}&action=restart`)) });
    }
    for (const v of getLatest<{ vms: Vm[] }>('vms')?.vms ?? []) out.push({ id: `v:${v.name}`, label: v.name, kind: 'VM', icon: Monitor, group: 'vms', run: close(() => nav(`/vms?vm=${encodeURIComponent(v.name)}`)) });
    for (const d of getLatest<StorageData>('storage')?.disks ?? []) out.push({ id: `d:${d.name}`, label: `${d.name} · ${d.model}`, kind: t('Disk'), icon: HardDrive, group: 'disks', run: close(() => nav(`/storage?disk=${d.name}`)) });
    for (const s of getLatest<{ services: ServiceState[] }>('services')?.services ?? []) out.push({ id: `s:${s.id}`, label: s.name, kind: t('Service'), icon: CircleCheckBig, group: 'services', run: close(() => nav(`/services?s=${encodeURIComponent(s.id)}`)) });
    // Custom Dashboard (spec §2.1): one entry per dashboard, "New dashboard" and "Present <default dashboard>"
    const dashboards = useSummaryStore.getState().items ?? [];
    for (const d of dashboards) out.push({ id: `db:${d.id}`, label: t('Dashboard · {name}', { name: d.name }), kind: t('Dashboard'), icon: LayoutTemplate, group: 'dashboards', run: close(() => nav(`/dashboards?d=${encodeURIComponent(d.id)}`)) });
    out.push({ id: 'a:dash-new', label: t('New dashboard'), kind: t('Action'), icon: Plus, group: 'actions', run: close(() => nav('/dashboards?view=all', { state: { focusTemplates: true } })) });
    const def = dashboards.find((d) => d.isDefault) ?? dashboards[0];
    if (def)
      out.push({
        id: 'a:dash-present',
        label: t('Present {name}', { name: def.name }),
        kind: t('Action'),
        icon: Presentation,
        group: 'actions',
        // fullscreen needs the user gesture of this click / Enter: request it before the URL changes (§10.1)
        run: close(() => {
          requestPresentationFullscreen();
          nav(`/dashboards?d=${encodeURIComponent(def.id)}&present=1`);
        }),
      });
    out.push({ id: 'a:theme', label: t('Toggle theme'), kind: t('Action'), icon: Sun, keys: 'T', group: 'actions', run: close(() => prefs.set({ theme: resolvedTheme() === 'dark' ? 'light' : 'dark' })) });
    out.push({ id: 'a:kiosk', label: t('Kiosk mode'), kind: t('Action'), icon: Maximize, keys: 'F', group: 'actions', run: close(() => prefs.set({ kiosk: true })) });
    out.push({ id: 'a:pause', label: useLiveMeta.getState().state === 'paused' ? t('Resume live updates') : t('Pause live updates'), kind: t('Action'), icon: Pause, keys: 'P', group: 'actions', run: close(() => setPaused(useLiveMeta.getState().state !== 'paused')) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? entries.filter((e) => e.label.toLowerCase().includes(s) || e.kind.toLowerCase().includes(s)) : entries.filter((e) => e.group === 'areas' || (e.group === 'actions' && !e.id.startsWith('cr:')));
    return list.slice(0, 40);
  }, [q, entries]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-palette flex justify-center px-4 pt-[14vh]" style={{ background: 'var(--cc-scrim)' }} onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="cc-float-strong flex max-h-[70vh] w-full max-w-[40rem] flex-col overflow-hidden rounded-[var(--cc-radius-xl)] shadow-dialog" role="dialog" aria-label={t('Command palette')} style={{ animation: 'cc-dialog-in var(--cc-dur-3) var(--cc-ease-out)' }}>
        <div className="flex h-12 items-center gap-3 border-b border-line-1 px-4" style={{ boxShadow: 'var(--cc-glow-accent)' }}>
          <Search className="size-4 text-fg-3" />
          <input
            ref={input}
            className="h-full flex-1 bg-transparent text-base text-fg-1 outline-none placeholder:text-fg-3"
            placeholder={t('Area, container, VM, disk or action …')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(filtered.length - 1, s + 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              if (e.key === 'Enter') filtered[sel]?.run();
              if (e.key === 'Escape') setOpen(false);
            }}
          />
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox">
          {filtered.map((e, i) => {
            const Icon = e.icon;
            return (
              <li key={e.id} role="option" aria-selected={i === sel} className={`flex h-9 cursor-pointer items-center gap-3 rounded-[var(--cc-radius-md)] px-3 text-sm ${i === sel ? 'bg-accent-bg text-fg-1' : 'text-fg-2'}`} onMouseEnter={() => setSel(i)} onClick={e.run}>
                <Icon className="size-4 text-fg-3" />
                <span className="flex-1 truncate">{e.label}</span>
                <span className="text-xs text-fg-3">{e.kind}</span>
                {e.keys && <Kbd>{e.keys}</Kbd>}
              </li>
            );
          })}
          {!filtered.length && <li className="px-3 py-6 text-center text-sm text-fg-3">{t('No matches')}</li>}
        </ul>
        <div className="flex gap-4 border-t border-line-1 px-4 py-2 text-2xs text-fg-3">
          <span>{t('↑↓ select')}</span><span>{t('↵ open')}</span><span>{t('Esc close')}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
