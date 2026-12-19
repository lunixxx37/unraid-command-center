// Presentation mode (spec §10, mockup presentation.html). Owns the window while mounted:
// - shell state `presenting` (no status bar, sidebar, bottom bar, banner, page padding), `data-cd-present` and
//   `--cd-root-px` on <html> (§6.3 formulas in rootSize.ts), all removed on exit and on unmount;
// - API fullscreen requested by the caller inside its gesture (requestPresentationFullscreen), left on Exit;
//   leaving it through the browser ends the presentation (fullscreenchange); URL starts run in the window and
//   offer "Enter fullscreen";
// - control pill (auto-hide 3 s), start hint (4 s), rotation with interval, pre-mount 2 s before the switch,
//   cross-fade (hard cut with reduced motion), 2 px progress line, keys (§5.7 scope presentation);
// - app-wide live pause off for the duration (restored on exit), wall-display behaviour (pointer hiding,
//   burn-in shift, wake lock + HTTPS notice), clock overlay, critical alert banner, connection pill;
// - saved documents through the REST client; newer saved revisions are picked up through the shared 30 s
//   summary poll; started from the editor it shows the draft with a "Draft" tag.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Info, MoveDown } from 'lucide-react';
import { Button, ErrorState, isModalOpen } from '@/components/ui';
import { setPaused, useLiveMeta, useNowCoarse } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import { usePrefs } from '@/lib/prefs';
import type { Range } from '@/lib/series';
import { useShell } from '@/shell/shellStore';
import { useWallDisplay } from '@/shell/useWallDisplay';
import { t, useLocale } from '@/i18n';
import { dashboardsClient, errorMessage } from '../client';
import { findBinding, useDashboardKeys } from '../editor/keyboard';
import { registryNormalizeContext } from '../widgets/normalizeContext';
import { currentEditorDraft } from '../editorBridge';
import { normalizeDoc } from '../model/validate';
import type { DashboardDoc, Device, PresentationSettings } from '../model/types';
import { DashboardRenderer, rootVars } from '../render';
import { useRemMetrics } from '../render/metrics';
import { useDashboardSummary } from '../summary';
import { ControlPill } from './ControlPill';
import { clearFullscreenRequest, exitPresentationFullscreen, fullscreenAvailable, holdPresentationFullscreen, presentationOwnsFullscreen, requestPresentationFullscreen, useIsFullscreen } from './fullscreen';
import { AlertBanner, ClockOverlay, ConnectionPill, PresentNote, ProgressLine, StartHint, useCriticalAlerts } from './overlays';
import { CROSSFADE_MS, DEFAULT_INTERVAL_S, PREMOUNT_MS, elapsed, intervalOf, pauseClock, resumeClock, rotationOrder, startClock, step, type RotationClock } from './rotation';
import { baseRootPx, presentationDevice, presentationRootPx } from './rootSize';
import './present.css';

export interface PresentationShellProps {
  /** rotation list (saved order) or a single id */
  ids: string[];
  /** dashboard shown first */
  startId: string;
  /** started from the editor: this document is shown for `startId` instead of the saved version, tagged "Draft" */
  fromEditorDraft?: DashboardDoc | null;
  /** start the rotation running (`&rotate=1` or "Start rotation"); otherwise it starts paused */
  rotate: boolean;
  /** return to where presentation was started (editor or view mode) */
  onExit: () => void;
  /** optional `&range=` override of the dashboards' default time range (§6.4) */
  range?: Range;
}

interface Entry {
  status: 'loading' | 'ready' | 'error';
  doc: DashboardDoc | null;
  name: string;
  savedRev: number;
  draft: boolean;
  /** ms epoch of the last successful load (a summary older than this cannot tell that it was deleted) */
  loadedAt: number;
  error?: string;
}

const PILL_HIDE_MS = 3000;
const HINT_MS = 4000;
const WAKE_NOTICE_MS = 8000;
const POINTER_IDLE_MS = 3000;
/** height of the critical alert banner (present.css --cd-pr-banner-h); the dashboard moves down by it */
const BANNER_PX = 40;
const DEFAULT_PRESENTATION: PresentationSettings = { scale: 'fit-screen', clock: 'off', clockPos: 'top-right' };

function normalize(raw: DashboardDoc): DashboardDoc {
  try {
    return normalizeDoc(raw, registryNormalizeContext).doc ?? raw;
  } catch {
    return raw;
  }
}

function useReducedMotion(): boolean {
  const pref = usePrefs((s) => s.motion);
  const system = useMedia('(prefers-reduced-motion: reduce)');
  return pref === 'reduced' || (pref === 'system' && system);
}

function useWindowSize(): { w: number; h: number } {
  const read = () => ({ w: typeof window === 'undefined' ? 1280 : window.innerWidth, h: typeof window === 'undefined' ? 720 : window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const on = () => setSize((prev) => {
      const n = read();
      return n.w === prev.w && n.h === prev.h ? prev : n;
    });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return size;
}

export function PresentationShell({ ids, startId, fromEditorDraft, rotate, onExit, range }: PresentationShellProps) {
  useLocale();
  const reduced = useReducedMotion();
  const win = useWindowSize();
  const summary = useDashboardSummary();
  const exitRef = useRef(onExit);
  exitRef.current = onExit;

  // ------------------------------------------------------------------------------------------------------------
  // Documents

  const fullOrder = useMemo(() => rotationOrder(ids, startId), [ids, startId]);
  const [entries, setEntries] = useState<Record<string, Entry>>(() => {
    if (!fromEditorDraft) return {};
    const ed = currentEditorDraft();
    const mine = ed?.id === startId;
    return { [startId]: { status: 'ready', doc: fromEditorDraft, name: mine ? ed!.name : '', savedRev: mine ? ed!.savedRev : 0, draft: true, loadedAt: Date.now() } };
  });
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const pending = useRef(new Set<string>());
  const abort = useRef<AbortController | null>(null);
  if (!abort.current) abort.current = new AbortController();
  useEffect(() => {
    const ac = abort.current;
    return () => {
      ac?.abort();
      abort.current = null;
    };
  }, []);

  const load = useCallback((id: string, force = false) => {
    const cur = entriesRef.current[id];
    if (!id || pending.current.has(id)) return;
    if (cur && !force && cur.status !== 'error') return;
    if (cur?.draft) return;
    pending.current.add(id);
    if (!cur) setEntries((e) => (e[id] ? e : { ...e, [id]: { status: 'loading', doc: null, name: '', savedRev: 0, draft: false, loadedAt: 0 } }));
    const signal = abort.current?.signal;
    dashboardsClient
      .get(id, signal)
      .then((r) => {
        pending.current.delete(id);
        setEntries((e) => ({ ...e, [id]: { status: 'ready', doc: normalize(r.saved), name: r.meta.name, savedRev: r.meta.savedRev, draft: false, loadedAt: Date.now() } }));
      })
      .catch((err: unknown) => {
        pending.current.delete(id);
        if ((err as Error)?.name === 'AbortError') return;
        setEntries((e) => {
          const prev = e[id];
          // a failed refresh keeps the document that is already shown
          if (prev?.status === 'ready') return e;
          return { ...e, [id]: { status: 'error', doc: null, name: prev?.name ?? '', savedRev: 0, draft: false, loadedAt: 0, error: errorMessage(err) } };
        });
      });
  }, []);

  const retryAll = useCallback(() => {
    for (const id of fullOrder) if (entriesRef.current[id]?.status === 'error') load(id, true);
  }, [fullOrder, load]);

  // newer saved revisions (30 s summary poll + other tabs), deleted dashboards
  useEffect(() => {
    const items = summary.items;
    if (!items) return;
    for (const [id, en] of Object.entries(entriesRef.current)) {
      if (en.draft || en.status !== 'ready') continue;
      const it = items.find((x) => x.id === id);
      if (!it) {
        if (summary.ts <= en.loadedAt) continue;
        setEntries((e) => ({ ...e, [id]: { ...en, status: 'error', doc: null, error: t('This dashboard no longer exists.') } }));
        continue;
      }
      if (it.savedRev > en.savedRev) load(id, true);
    }
  }, [summary.items, summary.ts, load]);

  const names = useMemo(() => {
    const out: Record<string, string> = {};
    for (const id of fullOrder) out[id] = entries[id]?.name || summary.items?.find((x) => x.id === id)?.name || '';
    return out;
  }, [fullOrder, entries, summary.items]);

  /** usable rotation list: dashboards that could not be loaded are skipped */
  const order = useMemo(() => fullOrder.filter((id) => entries[id]?.status !== 'error'), [fullOrder, entries]);
  const orderKey = order.join('|');
  const multi = order.length > 1;

  // ------------------------------------------------------------------------------------------------------------
  // Rotation

  const [currentId, setCurrentId] = useState(startId);
  const [clock, setClock] = useState<RotationClock>(() => startClock(Date.now(), !rotate));
  const paused = clock.pausedElapsed !== null;
  const [intervalS, setIntervalS] = useState<number>(DEFAULT_INTERVAL_S);
  const intervalMs = intervalS * 1000;
  const [preloadId, setPreloadId] = useState<string | null>(null);

  useEffect(() => {
    if (!multi) return;
    const ac = new AbortController();
    dashboardsClient
      .getPrefs(ac.signal)
      .then((p) => setIntervalS(intervalOf(p?.rotation?.intervalS)))
      .catch(() => undefined);
    return () => ac.abort();
  }, [multi]);

  const go = useCallback((id: string) => {
    setCurrentId(id);
    // the pre-mounted dashboard stays mounted until it is shown (PERF-2); another target drops it
    setPreloadId((p) => (p === id ? p : null));
    setClock((c) => startClock(Date.now(), c.pausedElapsed !== null));
  }, []);

  const togglePause = useCallback(() => {
    setClock((c) => (c.pausedElapsed !== null ? resumeClock(c, Date.now()) : pauseClock(c, Date.now())));
  }, []);

  // load the current and the next dashboard ahead of time
  useEffect(() => {
    load(currentId);
    if (multi) load(step(order, currentId, 1));
  }, [currentId, orderKey, multi, load]); // eslint-disable-line react-hooks/exhaustive-deps

  // the current dashboard failed or was deleted: move on (or show the error when nothing is left)
  useEffect(() => {
    if (entries[currentId]?.status !== 'error') return;
    if (order.length) go(step(fullOrder.filter((id) => id === currentId || order.includes(id)), currentId, 1));
  }, [entries, currentId, orderKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // interval: pre-mount the next dashboard 2 s before the switch, then switch
  useEffect(() => {
    if (!multi || paused) return;
    const el = elapsed(clock, Date.now(), intervalMs);
    const next = step(order, currentId, 1);
    const tPre = setTimeout(() => {
      load(next);
      setPreloadId(next);
    }, Math.max(0, intervalMs - PREMOUNT_MS - el));
    const tSwitch = setTimeout(() => go(next), Math.max(0, intervalMs - el));
    return () => {
      clearTimeout(tPre);
      clearTimeout(tSwitch);
    };
  }, [multi, paused, clock, intervalMs, orderKey, currentId, go, load]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------------------------------------------------------
  // Shown layer and cross-fade

  const [shownId, setShownId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const currentReady = entries[currentId]?.status === 'ready';
  useEffect(() => {
    if (!currentReady || shownId === currentId) return;
    setLeavingId(reduced ? null : shownId);
    setShownId(currentId);
    setPreloadId((p) => (p === currentId ? null : p));
  }, [currentReady, currentId, shownId, reduced]);
  useEffect(() => {
    if (!leavingId) return;
    const h = setTimeout(() => setLeavingId(null), CROSSFADE_MS + 80);
    return () => clearTimeout(h);
  }, [leavingId]);

  const shown = shownId ? entries[shownId] : undefined;
  const shownDoc = shown?.status === 'ready' ? shown.doc : null;
  const pres = shownDoc?.presentation ?? DEFAULT_PRESENTATION;

  // ------------------------------------------------------------------------------------------------------------
  // Root size (§6.3) and device

  // measured content height per dashboard and revision (PERF-5): a switch between known dashboards sets the root
  // size once, and the pre-mounted dashboard is measured during its pre-mount
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const heightKey = (id: string) => {
    const e = entries[id];
    return `${id}:${e?.savedRev ?? 0}:${e?.draft ? 1 : 0}`;
  };
  const contentH16 = shownId ? (heights.get(heightKey(shownId)) ?? null) : null;
  // the critical alert banner reserves its height at the top (the dashboard is moved down, never covered)
  const alerts = useCriticalAlerts();
  const banner = !!shownDoc && alerts.length > 0;
  const availW = Math.max(1, win.w - 4);
  const availH = Math.max(1, win.h - 4 - (banner ? BANNER_PX : 0));
  const rootPx = shownDoc
    ? presentationRootPx({ scale: pres.scale, design: shownDoc.design, windowW: availW, windowH: availH, contentH16 })
    : baseRootPx(win.w);
  const prevDevice = useRef<Device | null>(null);
  const device = presentationDevice(pres.scale, availW, rootPx, prevDevice.current);
  prevDevice.current = device;

  // enter / leave: presenting, live pause, kiosk; the attributes are removed on every way out
  const pauseWas = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const releaseFullscreen = holdPresentationFullscreen();
    const html = document.documentElement;
    useShell.getState().setPresenting(true);
    html.setAttribute('data-cd-present', '');
    if (pauseWas.current === null) pauseWas.current = useLiveMeta.getState().state === 'paused';
    setPaused(false);
    // kiosk and presentation would both run the wall-display behaviour (two burn-in shifts)
    if (usePrefs.getState().kiosk) usePrefs.getState().set({ kiosk: false });
    return () => {
      useShell.getState().setPresenting(false);
      html.removeAttribute('data-cd-present');
      html.style.removeProperty('--cd-root-px');
      if (pauseWas.current) setPaused(true);
      releaseFullscreen();
    };
  }, []);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--cd-root-px', `${rootPx}px`);
  }, [rootPx]);

  // Fit screen without a fold guide: measure the Desktop layout's height (normalised to a 16 px root).
  // The grid takes its px sizes from the shared rem metrics, which follow the root size one frame later than the
  // CSS (text, padding). A measurement in between mixes two root sizes and is skipped; the metrics update re-runs
  // the effect. The grid's height animation is off in present.css for the same reason.
  const metrics = useRemMetrics();
  const metricsRem = metrics.rem;
  const layerEls = useRef(new Map<string, HTMLDivElement>());
  const wantsMeasure = (id: string | null): id is string => {
    const d = id ? entries[id]?.doc : null;
    return !!d && (d.presentation?.scale ?? DEFAULT_PRESENTATION.scale) === 'fit-screen' && (d.design.foldGuide ?? 'off') === 'off';
  };
  const measureIds = [shownId, preloadId].filter(wantsMeasure).filter((id, i, a) => a.indexOf(id) === i);
  const measureSig = measureIds.map(heightKey).join('|');
  useEffect(() => {
    if (!measureIds.length || typeof ResizeObserver === 'undefined') return;
    const observers: ResizeObserver[] = [];
    for (const id of measureIds) {
      const key = heightKey(id);
      const sheet = layerEls.current.get(id)?.querySelector<HTMLElement>('.cd-sheet');
      if (!sheet) continue;
      const measure = () => {
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        if (Math.abs(rem - metricsRem) > 0.01) return;
        const h = sheet.offsetHeight;
        if (!h) return;
        const h16 = (h * 16) / rem;
        // a slightly smaller value keeps the previous one (no ping-pong); a larger one always applies, so the
        // content never ends up taller than the screen
        setHeights((prev) => {
          const old = prev.get(key);
          const next = old !== undefined && h16 <= old && old - h16 < 2 ? old : h16;
          if (old === next) return prev;
          const m = new Map(prev);
          m.set(key, next);
          return m;
        });
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(sheet);
      observers.push(ro);
    }
    return () => observers.forEach((ro) => ro.disconnect());
  }, [measureSig, metricsRem]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------------------------------------------------------
  // Fullscreen

  const isFs = useIsFullscreen();
  const enteredFs = useRef(false);
  const exit = useCallback(() => {
    enteredFs.current = false;
    exitPresentationFullscreen();
    exitRef.current();
  }, []);
  useEffect(() => {
    const on = () => {
      if (document.fullscreenElement) {
        if (presentationOwnsFullscreen()) enteredFs.current = true;
      } else if (enteredFs.current) {
        // the browser consumed Esc (or the user left fullscreen otherwise): end the presentation (§10.1)
        enteredFs.current = false;
        clearFullscreenRequest();
        exitRef.current();
      }
    };
    on();
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  const enterFullscreen = useCallback(() => {
    requestPresentationFullscreen();
  }, []);

  // ------------------------------------------------------------------------------------------------------------
  // Controls: pill visibility, hint, notices

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const [pillVisible, setPillVisible] = useState(false);
  const [hint, setHint] = useState(true);
  const [wakeNotice, setWakeNotice] = useState(false);
  const hover = useRef(false);
  const forcedUntil = useRef(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleHide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    const wait = Math.max(PILL_HIDE_MS, forcedUntil.current - Date.now());
    hideTimer.current = setTimeout(() => {
      if (hover.current || Date.now() < forcedUntil.current) {
        scheduleHide();
        return;
      }
      const pill = pillRef.current;
      // keyboard focus inside the pill would keep it on screen forever: hand it back to the stage
      if (pill && pill.contains(document.activeElement)) stageRef.current?.focus({ preventScroll: true });
      setPillVisible(false);
    }, wait);
  }, []);
  const poke = useCallback(() => {
    setPillVisible(true);
    scheduleHide();
  }, [scheduleHide]);
  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
  }, []);

  useEffect(() => {
    const h = setTimeout(() => setHint(false), HINT_MS);
    stageRef.current?.focus({ preventScroll: true });
    return () => clearTimeout(h);
  }, []);
  useEffect(() => {
    const on = () => poke();
    window.addEventListener('pointermove', on, { passive: true });
    window.addEventListener('pointerdown', on, { passive: true });
    window.addEventListener('touchstart', on, { passive: true });
    return () => {
      window.removeEventListener('pointermove', on);
      window.removeEventListener('pointerdown', on);
      window.removeEventListener('touchstart', on);
    };
  }, [poke]);

  const onWakeLockUnavailable = useCallback(() => {
    // over plain HTTP the browser does not offer a wake lock (G2): say so once, for 8 s
    if (typeof window !== 'undefined' && window.isSecureContext) return;
    setWakeNotice(true);
    forcedUntil.current = Date.now() + WAKE_NOTICE_MS;
    setPillVisible(true);
    scheduleHide();
  }, [scheduleHide]);
  useEffect(() => {
    if (!wakeNotice) return;
    const h = setTimeout(() => setWakeNotice(false), WAKE_NOTICE_MS);
    return () => clearTimeout(h);
  }, [wakeNotice]);

  useWallDisplay(stageRef, true, { idleMs: POINTER_IDLE_MS, onWakeLockUnavailable });

  // ------------------------------------------------------------------------------------------------------------
  // Keys

  const scrollShown = useCallback(
    (how: 'up' | 'down' | 'page-up' | 'page-down') => {
      const el = shownId ? layerEls.current.get(shownId) : null;
      if (!el) return;
      const line = Math.max(40, el.clientHeight * 0.12);
      const page = el.clientHeight * 0.9;
      const behavior: ScrollBehavior = reduced ? 'auto' : 'smooth';
      el.scrollBy({ top: how === 'up' ? -line : how === 'down' ? line : how === 'page-up' ? -page : page, behavior });
    },
    [shownId, reduced],
  );

  // §5.7 scope "presentation": Esc (in the window), ← →, Space, 1–9, ↑ ↓ PageUp PageDown; shell keys swallowed
  useDashboardKeys('presentation', {
    exit: () => exit(),
    prev: () => (multi ? go(step(order, currentId, -1)) : false),
    next: () => (multi ? go(step(order, currentId, 1)) : false),
    // Space pauses the rotation and never reaches a focused pill button (§10.2); without a rotation it activates
    // the focused pill button (Exit, Show clock …) instead of being swallowed (A11Y-11)
    pause: (e) => {
      if (!multi) return e.target instanceof Element && !!pillRef.current?.contains(e.target) ? false : undefined;
      if (!e.repeat) togglePause();
    },
    jump: (_e, info) => {
      const id = info.digit ? order[info.digit - 1] : undefined;
      if (id) go(id);
    },
    scrollUp: () => scrollShown('up'),
    scrollDown: () => scrollShown('down'),
    pageUp: () => scrollShown('page-up'),
    pageDown: () => scrollShown('page-down'),
  });

  // any key shows the control pill and focuses it (§13); command keys (arrows, Space, digits, Esc …) keep their
  // command, Tab moves into the pill from either end
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isModalOpen() || e.isComposing) return;
      poke();
      const pill = pillRef.current;
      if (e.ctrlKey || e.metaKey || e.altKey || !pill || pill.contains(document.activeElement)) return;
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph'].includes(e.key)) return;
      if (e.key !== 'Tab' && findBinding('presentation', e)) return;
      const focusable = [...pill.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])')];
      const target = e.key === 'Tab' && e.shiftKey ? focusable[focusable.length - 1] : focusable[0];
      if (target) {
        if (e.key === 'Tab') e.preventDefault();
        target.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [poke]);

  // ------------------------------------------------------------------------------------------------------------
  // Overlays

  const [clockOverride, setClockOverride] = useState<boolean | null>(null);
  const clockMode: PresentationSettings['clock'] = clockOverride === null ? pres.clock : clockOverride ? (pres.clock === 'off' ? 'time' : pres.clock) : 'off';

  // layers: leaving, shown and pre-mounted dashboards, in a stable DOM order (no remount on switch)
  const registerLayer = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) layerEls.current.set(id, el);
    else layerEls.current.delete(id);
  }, []);
  const getShownLayer = useCallback(() => (shownId ? (layerEls.current.get(shownId) ?? null) : null), [shownId]);
  // the current dashboard is listed too: right after a switch it is current before it is shown, and dropping it for
  // that one commit would remount the pre-mounted layer (PERF-2)
  const layerIds = fullOrder.filter((id) => (id === shownId || id === leavingId || id === preloadId || id === currentId) && entries[id]?.status === 'ready' && !!entries[id]?.doc);

  const chromeVars = useMemo(() => (shownDoc ? (rootVars(shownDoc.design) as CSSProperties) : undefined), [shownDoc]);
  const chromeTheme = shownDoc ? (shownDoc.design.base === 'light' ? 'light' : 'dark') : undefined;
  const nothingLeft = order.length === 0 && fullOrder.every((id) => entries[id]?.status === 'error');
  const nextId = multi ? step(order, currentId, 1) : null;
  const currentEntry = entries[currentId];
  const nameShown = names[currentId] || '';
  const canFs = fullscreenAvailable() && !isFs;

  return (
    <div ref={rootRef} className="cd-pr" data-theme={chromeTheme} style={chromeVars}>
      <div ref={stageRef} className="cd-pr-stage" data-banner={banner ? '1' : undefined} tabIndex={-1} role="region" aria-label={nameShown ? t('Presentation: {name}', { name: nameShown }) : t('Presentation')}>
        {layerIds.map((id) => (
          <PresentLayer
            key={id}
            id={id}
            doc={entries[id].doc!}
            state={id === shownId ? 'current' : id === leavingId ? 'leaving' : 'preload'}
            device={device}
            range={range}
            register={registerLayer}
          />
        ))}
        {nothingLeft && (
          <div className="cd-pr-center">
            <div className="flex flex-col items-center gap-3">
              <ErrorState title={t('The dashboard could not be loaded.')} reason={currentEntry?.error} onRetry={retryAll} />
              <Button onClick={exit}>{t('Exit')}</Button>
            </div>
          </div>
        )}
        {shownDoc && (
          <div className="cd-pr-themed">
            <AlertBanner alerts={alerts} />
            {clockMode !== 'off' && <ClockOverlay mode={clockMode} pos={pres.clockPos} belowBanner={alerts.length > 0} />}
          </div>
        )}
      </div>

      <div className="cd-pr-themed">
        {multi && <ProgressLine intervalMs={intervalMs} elapsedMs={elapsed(clock, Date.now(), intervalMs)} paused={paused} reduced={reduced} runKey={`${currentId}:${clock.startedAt}`} />}
        <StartHint visible={hint && !pillVisible} />
        <PresentNote visible={wakeNotice} icon={<Info aria-hidden />}>
          {t('The browser can keep the display awake only over HTTPS. Disable sleep on the display itself.')}
        </PresentNote>
        <BelowEdgeNote visible={!wakeNotice && pillVisible} getLayer={getShownLayer} />
        <ConnectionPill />
        <ControlPill
          ref={pillRef}
          visible={pillVisible}
          name={nameShown}
          draft={!!currentEntry?.draft}
          order={order}
          names={names}
          currentId={currentId}
          rotating={multi}
          paused={paused}
          nextName={nextId ? names[nextId] || '' : null}
          clock={clock}
          intervalMs={intervalMs}
          clockOn={clockMode !== 'off'}
          canFullscreen={canFs}
          onPrev={() => go(step(order, currentId, -1))}
          onNext={() => go(step(order, currentId, 1))}
          onTogglePause={togglePause}
          onJump={go}
          onToggleClock={() => setClockOverride(clockMode === 'off')}
          onFullscreen={enterFullscreen}
          onExit={exit}
          onPointerEnter={() => {
            hover.current = true;
          }}
          onPointerLeave={() => {
            hover.current = false;
            scheduleHide();
          }}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// One dashboard of the presentation. Memoised: the shell re-renders for its controls, the dashboard does not.

interface PresentLayerProps {
  id: string;
  doc: DashboardDoc;
  state: 'current' | 'leaving' | 'preload';
  device: Device;
  range?: Range;
  register: (id: string, el: HTMLDivElement | null) => void;
}

const PresentLayer = memo(function PresentLayer({ id, doc, state, device, range, register }: PresentLayerProps) {
  const ref = useCallback((el: HTMLDivElement | null) => register(id, el), [id, register]);
  // mounted straight as the shown dashboard (start, manual jump): fades in; a pre-mounted one cross-fades
  const [fresh] = useState(state === 'current');
  return (
    <div ref={ref} className="cd-pr-layer" data-state={state} data-fresh={fresh ? '1' : undefined} aria-hidden={state !== 'current' ? true : undefined} inert={state !== 'current'}>
      <DashboardRenderer doc={doc} mode="present" device={device} range={range} />
    </div>
  );
});

/** "Part of this dashboard is below the screen edge." while the pill is shown and content continues below. */
function BelowEdgeNote({ visible, getLayer }: { visible: boolean; getLayer: () => HTMLDivElement | null }) {
  const now = useNowCoarse();
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const el = getLayer();
    setBelow(!!el && el.scrollHeight - el.clientHeight - el.scrollTop > 4);
  }, [visible, now, getLayer]);
  return (
    <PresentNote visible={visible && below} icon={<MoveDown aria-hidden />}>
      {t('Part of this dashboard is below the screen edge.')}
    </PresentNote>
  );
}
