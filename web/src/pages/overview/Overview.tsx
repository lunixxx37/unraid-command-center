// Overview: freely customisable widget grid (DESIGN §7.1, §8). Layout per breakpoint and profile is stored on the server (/api/layout).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ResponsiveGridLayout, useContainerWidth, type Layout, type LayoutItem } from 'react-grid-layout';
import { ArrowDown, ArrowUp, GripVertical, Maximize2, Pencil, Settings2, X } from 'lucide-react';
import { Button, ConfirmDialog, Dialog, IconButton, PageHeader, Pill, Segmented, Skeleton, Toggle, toast } from '@/components/ui';
import { api } from '@/lib/api';
import { useMedia } from '@/lib/hooks';
import { useTopic } from '@/lib/live';
import { usePrefs } from '@/lib/prefs';
import { RANGE_OPTIONS } from '@/lib/series';
import type { Alert } from '@/shell/types';
import { t } from '@/i18n';
import { BPS, BREAKPOINTS, COLS, DEFAULT_PROFILE_NAME, WALL_PROFILE_NAME, bpLabel, bpName, defaultProfile, firstFree, layoutFor, nextInstanceId, normalizeStored, profileLabel, readingOrder, sameLayout, strip, typeOf, type Bp, type Item, type Profile, type Stored } from './layouts';
import { BY_ID, CATALOG, sizeFor } from './catalog';
import { CatalogDrawer, EditBar, SettingsPopover, WidgetBoundary } from './EditTools';
import { tj } from './kit';
import './overview.css';

// ---------- Breakpoint (window width) and grid metrics (rem → px, §8.1) ----------
function useBp(): Bp {
  const wall = useMedia('(min-width: 2560px)');
  const xl = useMedia('(min-width: 1920px)');
  const md = useMedia('(min-width: 1280px)');
  const sm = useMedia('(min-width: 640px)');
  return wall ? 'wall' : xl ? 'xl' : md ? 'md' : sm ? 'sm' : 'xs';
}

function readMetrics() {
  const cs = getComputedStyle(document.documentElement);
  const rem = parseFloat(cs.fontSize) || 16;
  const row = (parseFloat(cs.getPropertyValue('--cc-grid-row')) || 3.5) * rem;
  const gap = (parseFloat(cs.getPropertyValue('--cc-gap')) || 0.75) * rem;
  return { row, gap };
}
function useGridMetrics() {
  const [m, setM] = useState(readMetrics);
  useEffect(() => {
    const upd = () => setM((p) => {
      const n = readMetrics();
      return n.row === p.row && n.gap === p.gap ? p : n;
    });
    const ro = new ResizeObserver(upd);
    ro.observe(document.documentElement);
    const mo = new MutationObserver(upd);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-kiosk', 'data-kiosk-scale', 'data-density', 'style'] });
    window.addEventListener('resize', upd);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', upd);
    };
  }, []);
  return m;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

export default function Overview() {
  const kiosk = usePrefs((s) => s.kiosk);
  const setPrefs = usePrefs((s) => s.set);
  const bp = useBp();
  const metrics = useGridMetrics();
  const [sp, setSp] = useSearchParams();
  const { data: alerts } = useTopic<Alert[]>('alerts');

  // ----- stored layout -----
  const [stored, setStored] = useState<Stored | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<unknown>('/layout')
      .then((r) => setStored(normalizeStored(r)))
      .catch((e) => {
        setLoadErr(e.message);
        setStored(normalizeStored(null));
      });
  }, []);

  // ----- edit mode -----
  const [editKey, setEditKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [orig, setOrig] = useState<string>('');
  const [touched, setTouched] = useState<Set<Bp>>(new Set());
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [askApply, setAskApply] = useState(false);
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pop, setPop] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [resizing, setResizing] = useState<{ i: string; w: number; h: number } | null>(null);
  const [grabbed, setGrabbed] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const dragType = useRef<string | null>(null);
  const editing = draft !== null;

  const activeKey = kiosk ? 'wall' : stored?.active ?? 'standard';
  const profileKey = editKey ?? activeKey;
  const profile: Profile = draft ?? stored?.profiles[profileKey] ?? defaultProfile(DEFAULT_PROFILE_NAME);
  const cols = COLS[bp];
  const items = useMemo(() => layoutFor(profile, bp).filter((it) => BY_ID[typeOf(it.i)]), [profile, bp]);
  const dirty = editing && JSON.stringify(draft) !== orig;

  const startEdit = useCallback(() => {
    if (!stored || draft) return;
    const p = clone(stored.profiles[activeKey] ?? defaultProfile(activeKey === 'wall' ? WALL_PROFILE_NAME : DEFAULT_PROFILE_NAME));
    setEditKey(activeKey);
    setDraft(p);
    setOrig(JSON.stringify(p));
    setTouched(new Set());
  }, [stored, draft, activeKey]);

  const endEdit = useCallback(() => {
    setDraft(null);
    setEditKey(null);
    setTouched(new Set());
    setCatalogOpen(false);
    setPop(null);
    setGrabbed(null);
    setConfirmDiscard(false);
  }, []);

  const discard = useCallback(() => {
    if (dirty) setConfirmDiscard(true);
    else endEdit();
  }, [dirty, endEdit]);

  // Key E starts, Esc discards (capture phase so Esc does not also exit kiosk mode)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (!editing && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        startEdit();
      } else if (editing && e.key === 'Escape' && !grabbed && !pop) {
        e.preventDefault();
        e.stopPropagation();
        discard();
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [editing, startEdit, discard, grabbed, pop]);

  // ----- changes to the draft -----
  const setBpLayout = useCallback(
    (b: Bp, l: Item[]) => {
      setDraft((d) => {
        if (!d) return d;
        const cur = layoutFor(d, b);
        if (sameLayout(cur, l)) return d;
        return { ...d, layouts: { ...d.layouts, [b]: l } };
      });
      setTouched((t) => (t.has(b) ? t : new Set(t).add(b)));
    },
    [],
  );

  const onLayoutChange = useCallback(
    (l: Layout) => {
      if (!editing) return;
      setBpLayout(bp, strip(l.filter((it) => it.i !== '__dropping-elem__')));
    },
    [editing, bp, setBpLayout],
  );

  const usedIds = useMemo(() => {
    const s = new Set<string>();
    if (draft) for (const b of BPS) for (const it of layoutFor(draft, b)) s.add(it.i);
    return s;
  }, [draft]);

  const addWidget = useCallback(
    (type: string, at?: { x: number; y: number }) => {
      if (!draft) return;
      const def = BY_ID[type];
      const id = nextInstanceId(type, usedIds);
      const cur = layoutFor(draft, bp);
      let next: Item[];
      if (bp === 'xs') next = [...readingOrder(cur).map((it, y) => ({ ...it, y })), { i: id, x: 0, y: cur.length, w: 4, h: 1 }];
      else {
        const sz = sizeFor(def, cols);
        const p = at ?? firstFree(cur, sz.w, sz.h, cols);
        next = [...cur, { i: id, x: Math.min(p.x, cols - sz.w), y: p.y, w: sz.w, h: sz.h }];
      }
      setBpLayout(bp, next);
      setFlash(id);
      setCatalogOpen(false);
      setTimeout(() => document.querySelector(`[data-wid="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
      setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
    },
    [draft, bp, cols, usedIds, setBpLayout],
  );

  const hideWidget = useCallback(
    (id: string) => {
      if (!draft) return;
      setBpLayout(bp, layoutFor(draft, bp).filter((it) => it.i !== id));
      setPop(null);
      setGrabbed(null);
    },
    [draft, bp, setBpLayout],
  );

  const setSetting = useCallback((id: string, key: string, v: unknown) => {
    setDraft((d) => (d ? { ...d, settings: { ...d.settings, [id]: { ...(d.settings[id] ?? {}), [key]: v } } } : d));
  }, []);

  const resetDefault = useCallback(() => {
    setDraft((d) => (d ? { ...defaultProfile(d.name), layouts: {} } : d));
    setTouched(new Set(BPS));
  }, []);

  /** Carry selection changes (added/hidden) of the current breakpoint over to all other breakpoints. */
  const propagate = useCallback(
    (p: Profile): Profile => {
      const before = new Set(layoutFor(JSON.parse(orig || '{"layouts":{}}') as Profile, bp).map((it) => it.i));
      const src = layoutFor(p, bp);
      const now = new Set(src.map((it) => it.i));
      const added = readingOrder(src).filter((it) => !before.has(it.i));
      const removed = new Set([...before].filter((i) => !now.has(i)));
      const layouts = { ...p.layouts };
      for (const b of BPS) {
        if (b === bp) continue;
        let l = layoutFor(p, b).filter((it) => !removed.has(it.i));
        for (const it of added) {
          if (l.some((x) => x.i === it.i)) continue;
          if (b === 'xs') {
            l = [...readingOrder(l).map((x, y) => ({ ...x, y })), { i: it.i, x: 0, y: l.length, w: 4, h: 1 }];
            continue;
          }
          const sz = sizeFor(BY_ID[typeOf(it.i)], COLS[b]);
          const pos = firstFree(l, sz.w, sz.h, COLS[b]);
          l = [...l, { i: it.i, ...pos, w: sz.w, h: sz.h }];
        }
        layouts[b] = l;
      }
      return { ...p, layouts };
    },
    [bp, orig],
  );

  const persist = useCallback(
    async (key: string, p: Profile, opts: { activate?: boolean } = {}) => {
      if (!stored) return;
      setSaving(true);
      const next: Stored = { ...stored, active: opts.activate && !kiosk ? key : stored.active, profiles: { ...stored.profiles, [key]: p } };
      try {
        await api.put('/layout', next);
        setStored(next);
        toast({ tone: 'ok', title: t('Layout saved'), detail: t('Profile "{name}"', { name: profileLabel(key, p.name) }) });
        endEdit();
      } catch (e) {
        toast({ tone: 'crit', title: t('Saving failed'), detail: (e as Error).message });
      } finally {
        setSaving(false);
        setAskApply(false);
      }
    },
    [stored, kiosk, endEdit],
  );

  const onSave = useCallback(() => {
    if (!draft) return;
    // Only ask when the widget selection differs from the other sizes and only one breakpoint was edited
    const ids = new Set(layoutFor(draft, bp).map((it) => it.i));
    const before = layoutFor(JSON.parse(orig || '{"layouts":{}}') as Profile, bp);
    const differs = before.length !== ids.size || before.some((it) => !ids.has(it.i));
    if (touched.size === 1 && touched.has(bp) && differs) setAskApply(true);
    else void persist(profileKey, draft, { activate: true });
  }, [draft, bp, touched, persist, profileKey, orig]);

  const switchProfile = useCallback(
    (k: string) => {
      if (!stored) return;
      const p = clone(stored.profiles[k] ?? defaultProfile(k));
      setEditKey(k);
      setDraft(p);
      setOrig(JSON.stringify(p));
      setTouched(new Set());
    },
    [stored],
  );

  // ----- keyboard in the grid (§8.4 item 9) -----
  const onWidgetKey = useCallback(
    (e: React.KeyboardEvent, id: string) => {
      if (!draft) return;
      const cur = layoutFor(draft, bp);
      const it = cur.find((x) => x.i === id);
      if (!it) return;
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        setGrabbed((g) => (g === id ? null : id));
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        hideWidget(id);
        return;
      }
      if (e.key === 'Escape' && grabbed === id) {
        e.preventDefault();
        e.stopPropagation();
        setGrabbed(null);
        return;
      }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key as 'ArrowLeft'];
      if (!d || grabbed !== id) return;
      e.preventDefault();
      const def = BY_ID[typeOf(id)];
      const sz = sizeFor(def, cols);
      let n: Item;
      if (bp === 'xs') {
        const order = readingOrder(cur);
        const idx = order.findIndex((x) => x.i === id);
        const j = Math.max(0, Math.min(order.length - 1, idx + d[1] + d[0]));
        order.splice(j, 0, order.splice(idx, 1)[0]);
        setBpLayout(bp, order.map((x, y) => ({ ...x, y })));
        return;
      }
      if (e.shiftKey) n = { ...it, w: Math.max(sz.minW, Math.min(cols - it.x, it.w + d[0])), h: Math.max(sz.minH, it.h + d[1]) };
      else n = { ...it, x: Math.max(0, Math.min(cols - it.w, it.x + d[0])), y: Math.max(0, it.y + d[1]) };
      // When moving up, jump over a neighbouring widget
      if (!e.shiftKey && d[1] < 0) {
        const above = cur.filter((x) => x.i !== id && x.y + x.h <= it.y && x.x < it.x + it.w && x.x + x.w > it.x).sort((a, b) => b.y + b.h - (a.y + a.h))[0];
        if (above) n = { ...n, y: above.y };
      }
      if (!e.shiftKey && d[1] > 0) {
        const below = cur.filter((x) => x.i !== id && x.y >= it.y + it.h && x.x < it.x + it.w && x.x + x.w > it.x).sort((a, b) => a.y - b.y)[0];
        if (below) n = { ...n, y: below.y + below.h };
      }
      setBpLayout(bp, cur.map((x) => (x.i === id ? n : x)));
    },
    [draft, bp, cols, grabbed, hideWidget, setBpLayout],
  );

  // ----- grid layouts for all breakpoints with minimum sizes -----
  const rglLayouts = useMemo(() => {
    const out: Partial<Record<Bp, LayoutItem[]>> = {};
    for (const b of BPS) {
      if (b === 'xs') continue;
      out[b] = layoutFor(profile, b)
        .filter((it) => BY_ID[typeOf(it.i)])
        .map((it) => {
          const sz = sizeFor(BY_ID[typeOf(it.i)], COLS[b]);
          return { ...it, w: Math.min(it.w, COLS[b]), minW: sz.minW, minH: sz.minH };
        });
    }
    return out;
  }, [profile]);

  const pitch = metrics.row + metrics.gap;

  const renderWidget = (it: Item, idx: number, stack: boolean) => {
    const def = BY_ID[typeOf(it.i)];
    const C = def.Comp;
    return (
      <div
        key={it.i}
        data-wid={it.i}
        className={`ov-item @container/w ${flash === it.i ? 'ov-flash' : ''}`}
        data-editing={editing ? '1' : undefined}
        data-grabbed={grabbed === it.i ? '1' : undefined}
        style={{ ['--ov-i' as string]: idx, ...(stack ? stackStyle(def.id) : {}) }}
      >
        <WidgetBoundary title={t(def.title)}>
          <C id={it.i} s={profile.settings[it.i] ?? {}} editing={editing} rows={stack ? null : it.h} cols={stack ? null : it.w} />
        </WidgetBoundary>
        {editing && !stack && (
          <>
            <div className="widget-head" tabIndex={0} role="button" aria-label={t('{title}: Space grabs, arrow keys move, Shift+arrow resizes, Delete hides', { title: t(def.title) })} aria-pressed={grabbed === it.i} onKeyDown={(e) => onWidgetKey(e, it.i)} onBlur={() => setGrabbed((g) => (g === it.i ? null : g))} />
            <div className="ov-tools" onMouseDown={(e) => e.stopPropagation()}>
              {def.settings?.length ? (
                <IconButton label={t('Settings')} active={pop?.id === it.i} onClick={(e) => setPop(pop?.id === it.i ? null : { id: it.i, anchor: e.currentTarget as HTMLElement })}>
                  <Settings2 />
                </IconButton>
              ) : null}
              <IconButton label={t('Hide')} tone="danger" onClick={() => hideWidget(it.i)}>
                <X />
              </IconButton>
            </div>
            {resizing?.i === it.i && <div className="ov-size">{resizing.w} × {resizing.h}</div>}
          </>
        )}
      </div>
    );
  };

  const showAlertsInStack = (alerts ?? []).some((a) => !a.ended);
  const profiles = stored ? Object.entries(stored.profiles).map(([key, p]) => ({ key, name: p.name })) : [];
  const placedTypes = useMemo(() => new Set(items.map((it) => typeOf(it.i))), [items]);

  return (
    <>
      <PageHeader
        title="Overview"
        sub={
          <>
            {t('At a glance · Layout "{name}"', { name: profileLabel(profileKey, profile.name) })}
            {loadErr && <Pill tone="warn" className="ml-2" tip={loadErr}>{t('Saved layout not loaded')}</Pill>}
          </>
        }
      >
        <Segmented label={t('Chart time range')} value={(sp.get('range') ?? '1h') as string} options={RANGE_OPTIONS} onChange={(v) => setSp((p) => { const n = new URLSearchParams(p); if (v === '1h') n.delete('range'); else n.set('range', v); return n; }, { replace: true })} />
        {!editing && (
          <Button icon={<Pencil />} onClick={startEdit} disabled={!stored} title={t('Edit layout (E)')}>
            {t('Edit layout')}
          </Button>
        )}
        <Button variant="tertiary" className="max-sm:hidden" icon={<Maximize2 />} onClick={() => setPrefs({ kiosk: true })} title={t('Wall display mode (F)')}>
          {t('Kiosk')}
        </Button>
      </PageHeader>

      {editing && (
        <EditBar
          kiosk={kiosk}
          profiles={profiles}
          profileKey={profileKey}
          onProfile={switchProfile}
          onSaveAs={() => setSaveAs('')}
          onAdd={() => setCatalogOpen(true)}
          onReset={resetDefault}
          onDiscard={discard}
          onSave={onSave}
          saving={saving}
        />
      )}

      {!stored ? (
        <div className="grid grid-cols-4 gap-[var(--cc-gap)] sm:grid-cols-8 md:grid-cols-12">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="col-span-4 h-32" />)}
        </div>
      ) : bp === 'xs' ? (
        editing ? (
          <StackEditor
            items={readingOrder(items)}
            onOrder={(l) => setBpLayout('xs', l.map((it, y) => ({ ...it, x: 0, y, w: 4, h: 1 })))}
            onAdd={(id) => addWidget(id)}
          />
        ) : (
          <div className="flex flex-col gap-[var(--cc-gap)]">
            {readingOrder(items)
              .filter((it) => typeOf(it.i) !== 'alerts.active' || showAlertsInStack)
              .map((it, i) => renderWidget(it, i, true))}
          </div>
        )
      ) : (
        <Measured className="ov-grid" data-editing={editing ? '1' : undefined} style={{ ['--ov-pitch' as string]: `${pitch}px` }}>
          {(width) => (
            <ResponsiveGridLayout
              // Remount when the breakpoint changes: otherwise RGL occasionally keeps the layout of the previous size
              key={bp}
              width={width}
              breakpoint={bp}
              breakpoints={BREAKPOINTS}
              cols={COLS}
              layouts={rglLayouts}
              rowHeight={metrics.row}
              margin={[metrics.gap, metrics.gap]}
              containerPadding={[0, 0]}
              dragConfig={{ enabled: editing, handle: '.widget-head', cancel: '.ov-tools' }}
              resizeConfig={{ enabled: editing, handles: ['se'] }}
              dropConfig={{
                enabled: editing,
                defaultItem: { w: 3, h: 2 },
                onDragOver: () => {
                  const t = dragType.current;
                  if (!t || !BY_ID[t]) return false;
                  const sz = sizeFor(BY_ID[t], cols);
                  return { w: sz.w, h: sz.h };
                },
              }}
              onDrop={(_l, item) => {
                const t = dragType.current;
                dragType.current = null;
                if (t && item) addWidget(t, { x: item.x, y: item.y });
              }}
              onLayoutChange={onLayoutChange}
              onResizeStart={(_l, _o, n) => n && setResizing({ i: n.i, w: n.w, h: n.h })}
              onResize={(_l, _o, n) => n && setResizing({ i: n.i, w: n.w, h: n.h })}
              onResizeStop={() => setResizing(null)}
            >
              {items.map((it, i) => renderWidget(it, i, false))}
            </ResponsiveGridLayout>
          )}
        </Measured>
      )}

      {editing && pop && BY_ID[typeOf(pop.id)] && (
        <SettingsPopover anchor={pop.anchor} def={BY_ID[typeOf(pop.id)]} values={profile.settings[pop.id] ?? {}} onChange={(k, v) => setSetting(pop.id, k, v)} onClose={() => setPop(null)} />
      )}

      <CatalogDrawer open={catalogOpen} onClose={() => setCatalogOpen(false)} placed={placedTypes} cols={cols} onAdd={(id) => addWidget(id)} onDragType={(t) => (dragType.current = t)} />

      <ConfirmDialog open={confirmDiscard} onClose={() => setConfirmDiscard(false)} onConfirm={endEdit} title={t('Discard changes?')} actionLabel={t('Discard')}>
        {t('The layout returns to the state it had before editing.')}
      </ConfirmDialog>

      <Dialog
        open={askApply}
        onClose={() => setAskApply(false)}
        title={t('Apply to other screen sizes too?')}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setAskApply(false)}>{t('Cancel')}</Button>
            <Button onClick={() => draft && persist(profileKey, propagate(draft), { activate: true })}>{t('Apply to all')}</Button>
            <Button variant="primary" autoFocus onClick={() => draft && persist(profileKey, draft, { activate: true })}>{t('Only {size}', { size: bpName(bp) })}</Button>
          </>
        }
      >
        {tj('Only the {size} size was edited. Applying means that added and hidden widgets also apply to the other sizes; their arrangement stays the same.', { size: <b className="text-fg-1">{bpLabel(bp)}</b> })}
      </Dialog>

      <Dialog
        open={saveAs !== null}
        onClose={() => setSaveAs(null)}
        title={t('Save as new profile')}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setSaveAs(null)}>{t('Cancel')}</Button>
            <Button
              variant="primary"
              disabled={!saveAs?.trim() || saving}
              onClick={() => {
                if (!draft || !saveAs?.trim()) return;
                const key = `p${Date.now().toString(36)}`;
                setSaveAs(null);
                void persist(key, { ...draft, name: saveAs.trim() }, { activate: true });
              }}
            >
              {t('Save')}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5">
          <span className="label-micro">{t('Name')}</span>
          <input className="cc-input" autoFocus value={saveAs ?? ''} maxLength={40} onChange={(e) => setSaveAs(e.target.value)} />
        </label>
      </Dialog>
    </>
  );
}

/** Container with a measured width (the hook needs the element at mount time). */
function Measured({ children, ...rest }: { children: (width: number) => React.ReactNode } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & { 'data-editing'?: string }) {
  const { width, containerRef, mounted } = useContainerWidth({ measureBeforeMount: true, debounceTimeout: 60 });
  return (
    <div ref={containerRef} {...rest}>
      {mounted && width > 0 ? children(width) : null}
    </div>
  );
}

/** Heights in the stack (phone): charts and scrolling lists need a fixed height. */
function stackStyle(type: string): React.CSSProperties {
  if (type === 'chart.load' || type === 'chart.net') return { height: '17rem' };
  if (type === 'events.stream' || type === 'docker.top') return { height: '22rem' };
  if (type === 'alerts.active') return { maxHeight: '22rem' };
  return {};
}

// ---------- Phone: list with reordering and hiding (§8.3) ----------
function StackEditor({ items, onOrder, onAdd }: { items: Item[]; onOrder: (l: Item[]) => void; onAdd: (id: string) => void }) {
  const placed = new Set(items.map((it) => typeOf(it.i)));
  const hidden = CATALOG.filter((d) => !placed.has(d.id));
  const move = (i: number, d: number) => {
    const l = [...items];
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    onOrder(l);
  };
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((it, i) => (
        <div key={it.i} className="cc-panel flex !flex-row items-center gap-2 px-3 py-2">
          <GripVertical className="size-4 text-fg-3" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-sm text-fg-1">
            {t(BY_ID[typeOf(it.i)].title)}
            {it.i.includes('#') ? ` ${it.i.split('#')[1]}` : ''}
            <span className="ml-1.5 text-2xs text-fg-3">{t(BY_ID[typeOf(it.i)].group)}</span>
          </span>
          <IconButton label={t('Move up')} onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp /></IconButton>
          <IconButton label={t('Move down')} onClick={() => move(i, 1)} disabled={i === items.length - 1}><ArrowDown /></IconButton>
          <Toggle checked onChange={() => onOrder(items.filter((x) => x.i !== it.i))} label={<span className="sr-only">{t('Visible')}</span>} />
        </div>
      ))}
      {hidden.length > 0 && <h3 className="label-micro mt-3">{t('Hidden')}</h3>}
      {hidden.map((d) => (
        <div key={d.id} className="cc-panel flex !flex-row items-center gap-2 px-3 py-2 opacity-70">
          <span className="min-w-0 flex-1 truncate text-sm text-fg-2">
            {t(d.title)}
            <span className="ml-1.5 text-2xs text-fg-3">{t(d.group)}</span>
          </span>
          <Toggle checked={false} onChange={() => onAdd(d.id)} label={<span className="sr-only">{t('Visible')}</span>} />
        </div>
      ))}
    </div>
  );
}


