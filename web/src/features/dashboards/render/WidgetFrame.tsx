// Widget frame (spec §6.1, §5.6.3, §5.6.4, §7.2, DS §6.20): everything around the widget content. Header
// (shown / compact / hidden, title rules, description, icon, range pill, availability pill, header extras, live
// dot, stale pill, link arrow), the Appearance overrides as CSS custom properties on the wrapper (plus a nested
// scoped chart theme when they change colours charts read), availability (checking skeleton, hatched
// unavailable block with its action link, error), the critical glow in presentation (status reported by the
// content through setStatus, §8.3), the unknown-type placeholder and an error boundary per widget.
// Widget components render content only and know nothing of the frame.
import { Component, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ErrorInfo, type ReactNode } from 'react';
import { Puzzle } from 'lucide-react';
import { Link } from 'react-router';
import { ErrorState, Panel, Pill, Tip, iconComponent } from '@/components/ui';
import { ChartThemeProvider } from '@/lib/chartTheme';
import { useIsStale } from '@/lib/live';
import type { Range } from '@/lib/series';
import { t } from '@/i18n';
import type { Appearance, Device, LinkTarget, WidgetItem } from '../model/types';
import { rangeLabel, rangePillTip, resolveRange } from '../data/range';
import { reloadSources } from '../data/sources';
import { getWidgetType } from '../widgets/registry';
import { useAvailability, blocksContent } from '../widgets/availability';
import { AvailabilityBlock, AvailabilityPill, LimitedNote, type SkeletonShape } from '../widgets/common/blocks';
import { ValueSizeProvider } from '../widgets/common/values';
import type { Availability, WidgetRenderProps, WidgetType } from '../widgets/types';
import { useFrameDefaults } from './context';
import { appearanceStyle, mergeAppearance } from './style';
import { MODE_FLAGS, type RenderMode } from './types';

export interface WidgetFrameProps {
  item: WidgetItem;
  /** grid cells of the current device (members: cells of the group grid, cols = group width) */
  size: { w: number; h: number; cols: number };
  /** defaults from the surrounding DashboardRenderer, else 'thumbnail' (library preview: inert) */
  mode?: RenderMode;
  device?: Device;
  /** dashboard range the widget resolves against */
  range?: Range;
  /** appearance inherited from the group (member values win) */
  baseAppearance?: Appearance;
  className?: string;
  style?: CSSProperties;
}

/** Href of the header arrow (view mode only): link target or the type's default area. */
export function linkHref(link: LinkTarget | undefined, def: Pick<WidgetType, 'defaultLink'> | undefined): string | undefined {
  if (link === 'none') return undefined;
  if (link && typeof link === 'object') return typeof link.dashboard === 'string' && link.dashboard ? `/dashboards?d=${encodeURIComponent(link.dashboard)}` : def?.defaultLink;
  return def?.defaultLink;
}

/** Whether a widget type renders without a panel surface for a variant (`bare` may depend on the variant). */
export function isBareWidget(def: Pick<WidgetType, 'bare'> | undefined, variant: string): boolean {
  if (!def) return false;
  return typeof def.bare === 'function' ? !!def.bare(variant) : !!def.bare;
}

/** App route of an availability action, or undefined (only in-app paths are followed). */
export function actionRoute(a: Availability['action'] | undefined): string | undefined {
  const to = a?.to;
  return typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') ? to : undefined;
}

/** Title shown in the header: null → translated type name, '' → none, otherwise the user's text (never translated). */
export function frameTitle(item: Pick<WidgetItem, 'title' | 'type'>, def: Pick<WidgetType, 'name'> | undefined): string {
  if (item.title === null || item.title === undefined) return def ? t(def.name) : item.type;
  return item.title;
}

function sameSize(a: WidgetFrameProps['size'], b: WidgetFrameProps['size']) {
  return a.w === b.w && a.h === b.h && a.cols === b.cols;
}

/**
 * The frame of one widget instance. Memoised: a parent re-render with equal item, size and options does not
 * re-render the widget.
 */
export const WidgetFrame = memo(
  function WidgetFrame(props: WidgetFrameProps) {
    const def = getWidgetType(props.item.type);
    return def ? <KnownFrame {...props} def={def} /> : <UnknownFrame {...props} />;
  },
  (a, b) =>
    a.item === b.item &&
    sameSize(a.size, b.size) &&
    a.mode === b.mode &&
    a.device === b.device &&
    a.range === b.range &&
    a.baseAppearance === b.baseAppearance &&
    a.className === b.className &&
    a.style === b.style,
);

// ---------------------------------------------------------------------------------------------------------------

function useFrameOptions(p: WidgetFrameProps) {
  const ctx = useFrameDefaults();
  const mode = p.mode ?? ctx?.mode ?? 'thumbnail';
  return {
    mode,
    flags: MODE_FLAGS[mode],
    device: p.device ?? ctx?.device ?? 'desktop',
    range: p.range ?? ctx?.range ?? '24h',
    designRev: ctx?.designRev ?? '',
  };
}

function useAppearance(base: Appearance | undefined, own: Appearance | undefined) {
  return useMemo(() => {
    const merged = mergeAppearance(base, own);
    const s = appearanceStyle(merged);
    return { merged, vars: s.vars as CSSProperties, chartColors: s.chartColors, key: s.chartColors ? JSON.stringify(s.vars) : '' };
  }, [base, own]);
}

function skeletonShape(def: WidgetType, variant: string): SkeletonShape {
  if (/list|table|stream|rows|top/.test(variant)) return 'list';
  if (/chart|line|area|bars|history/.test(variant)) return 'chart';
  return def.size.h <= 2 ? 'value' : 'block';
}

interface KnownProps extends WidgetFrameProps {
  def: WidgetType;
}

function KnownFrame(p: KnownProps) {
  const { def, item, size } = p;
  const o = useFrameOptions(p);
  const settings = useMemo(() => {
    const s: Record<string, unknown> = {};
    for (const d of def.settings) s[d.key] = d.default;
    for (const [k, v] of Object.entries(item.settings ?? {})) if (v !== undefined) s[k] = v;
    return s;
  }, [def, item.settings]);
  const variant = useMemo(() => {
    const v = item.variant;
    return v && def.variants.some((x) => x.value === v) ? v : (def.variants[0]?.value ?? '');
  }, [def, item.variant]);
  // the widget's own range choice: the setting with a range control (key 'range', or 'period' for geo/security)
  const rangeKey = useMemo(() => def.settings.find((s) => s.control.kind === 'range')?.key ?? 'range', [def]);
  const rangeChoice = settings[rangeKey];
  const res = useMemo(() => resolveRange(def.ranges, o.range, rangeChoice), [def.ranges, o.range, rangeChoice]);
  const availability = useAvailability(def, settings, variant);
  // one /sources subscription per frame (useAvailability); "Try again" refetches without subscribing (PERF-7)
  const reload = reloadSources;

  // header extras and live freshness reported by the content
  const [extra, setExtra] = useState<ReactNode>(null);
  const setHeaderExtra = useCallback((n: ReactNode) => setExtra(n ?? null), []);
  const tsRef = useRef<number | null>(null);
  const [live, setLiveOn] = useState(false);
  const [intervalMs, setIntervalMs] = useState<number>(def.intervalMs ?? 2000);
  const setLive = useCallback<WidgetRenderProps['setLive']>(
    (s) => {
      tsRef.current = s.ts;
      setLiveOn(!!s.live);
      if (s.intervalMs) setIntervalMs(s.intervalMs);
    },
    [],
  );
  // status reported by the content (critical glow in presentation, §8.3)
  // (kept per type and variant: a report of a former type or variant does not count)
  const statusKey = `${item.type}|${variant}`;
  const statusKeyRef = useRef(statusKey);
  statusKeyRef.current = statusKey;
  const [reported, setReported] = useState<{ key: string; s: 'ok' | 'warn' | 'crit' } | null>(null);
  const setStatus = useCallback<NonNullable<WidgetRenderProps['setStatus']>>((s) => {
    const key = statusKeyRef.current;
    setReported((prev) => (s ? (prev && prev.key === key && prev.s === s ? prev : { key, s }) : prev ? null : prev));
  }, []);
  const status = reported && reported.key === statusKey ? reported.s : null;
  const [staleTs, setStaleTs] = useState<number | null>(null);
  useEffect(() => {
    if (!live) setStaleTs(null);
  }, [live]);

  const app = useAppearance(p.baseAppearance, item.appearance);
  const [host, setHost] = useState<HTMLDivElement | null>(null);

  const headerMode = item.header ?? def.headerDefault ?? 'shown';
  const title = frameTitle(item, def);
  const Icon = iconComponent(app.merged?.icon);
  const href = o.flags.navigable ? linkHref(item.link, def) : undefined;
  const stale = staleTs !== null;
  const blocked = blocksContent(availability);
  const bare = isBareWidget(def, variant);
  const glow = o.mode === 'present' && status === 'crit' && !blocked ? 'crit' : undefined;

  const rangePill =
    def.ranges && res.adjusted && !blocked ? (
      <Pill tone="off" icon={false} tip={o.flags.interactive ? rangePillTip(res, o.range) : undefined}>
        {rangeLabel(res.range)}
      </Pill>
    ) : null;
  const actions =
    rangePill || extra || availability.state !== 'available' ? (
      <span className="cd-head-actions">
        {!blocked && extra}
        {rangePill}
        <AvailabilityPill availability={availability} />
      </span>
    ) : null;
  useHeaderFit(host, !bare && headerMode !== 'hidden', `${headerMode}|${!!title}|${!!Icon}|${!!actions}|${stale}|${!!item.description}|${!!href}`);

  const insteadDef = availability.instead ? getWidgetType(availability.instead) : undefined;
  // the action of the block: a link into the app where the page may navigate (view mode); "Replace with …" is
  // offered by the properties panel in the editor, where the frame content is inert
  const actionTo = o.flags.navigable ? actionRoute(availability.action) : undefined;
  const actionNode =
    actionTo && availability.action ? (
      <Link className="cc-link text-sm" to={actionTo}>
        {t(availability.action.label)}
      </Link>
    ) : undefined;
  const content = blocked ? (
    <AvailabilityBlock
      availability={availability}
      size={size}
      shape={skeletonShape(def, variant)}
      insteadName={insteadDef ? t(insteadDef.name) : undefined}
      action={actionNode}
      onRetry={o.flags.interactive ? reload : undefined}
    />
  ) : (
    <WidgetErrorBoundary resetKey={item} interactive={o.flags.interactive}>
      <WidgetBody
        def={def}
        item={item}
        settings={settings}
        variant={variant}
        range={res.range}
        rangeAdjusted={res.adjusted}
        interactive={o.flags.interactive}
        navigable={o.flags.navigable}
        w={size.w}
        h={size.h}
        cols={size.cols}
        device={o.device}
        availability={availability}
        setHeaderExtra={setHeaderExtra}
        setLive={setLive}
        setStatus={setStatus}
      />
    </WidgetErrorBoundary>
  );

  const body = bare ? (
    <div className="cd-frame cd-bare" data-glow={glow}>
      {content}
    </div>
  ) : (
    <Panel
      className="cd-frame"
      title={
        headerMode !== 'hidden' && (title || Icon) ? (
          <>
            {Icon && <Icon className="cd-title-icon" aria-hidden />}
            {title}
          </>
        ) : undefined
      }
      meta={headerMode !== 'hidden' && item.description ? item.description : undefined}
      live={live && !blocked}
      stale={stale && !blocked}
      staleTs={staleTs}
      actions={actions}
      to={href}
      headless={headerMode === 'hidden'}
      footer={availability.state === 'limited' && headerMode !== 'hidden' ? <LimitedNote availability={availability} /> : undefined}
      glow={glow}
      bodyClassName="cd-frame-body"
    >
      <div className="cd-content">{content}</div>
    </Panel>
  );

  const wrapped = (
    <div
      ref={setHost}
      className={`cd-fw ${p.className ?? ''}`}
      data-cd-type={item.type}
      data-cd-header={headerMode}
      data-cd-title={app.merged?.titleStyle}
      data-cd-bare={bare ? '1' : undefined}
      data-cd-status={status && !blocked ? status : undefined}
      style={p.style ? { ...app.vars, ...p.style } : app.vars}
    >
      <ValueSizeProvider size={app.merged?.valueSize}>
        {app.chartColors ? (
          <ChartThemeProvider host={host} revisionKey={`${o.designRev}|${app.key}`}>
            {body}
          </ChartThemeProvider>
        ) : (
          body
        )}
      </ValueSizeProvider>
      {headerMode === 'hidden' && live && !stale && !blocked && !bare && <span className="cc-live cd-live-corner" aria-label={t('Live')} />}
      {live && !blocked && <StaleWatcher tsRef={tsRef} intervalMs={intervalMs} onChange={setStaleTs} />}
    </div>
  );

  // description as tooltip when the header is hidden (§5.6.3)
  return headerMode === 'hidden' && item.description && o.flags.interactive ? <Tip content={item.description}>{wrapped}</Tip> : wrapped;
}

/**
 * Header fit (narrow widgets): the title truncates first (CSS: the right-hand group keeps its width), the pills stay
 * whole. When even the pills do not fit next to a minimal title (about one letter and the ellipsis),
 * `data-cd-pills="icon"` on the wrapper reduces them to their icons (CSS) and the group gets the full text as
 * tooltip; the live dot always stays. Measured on the rendered header (own CSS px, valid under the sheet's CSS zoom)
 * whenever it resizes or the pill texts change.
 */
function useHeaderFit(host: HTMLElement | null, active: boolean, sig: string) {
  useLayoutEffect(() => {
    if (!host) return;
    const head = active ? host.querySelector<HTMLElement>(':scope > .cd-frame > .cc-panel-head') : null;
    const right = head?.lastElementChild as HTMLElement | null | undefined;
    if (!head || !right) {
      host.removeAttribute('data-cd-pills');
      return;
    }
    const fit = () => {
      const group = right.querySelector<HTMLElement>('.cd-head-actions');
      host.removeAttribute('data-cd-pills');
      const cs = getComputedStyle(head);
      const inner = head.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      let compact = false;
      if (inner > 0 && group && group.childElementCount > 0) {
        const kids = Array.from(head.children) as HTMLElement[];
        let need = (parseFloat(cs.columnGap) || 0) * (kids.length - 1);
        for (const k of kids) {
          if (k.classList.contains('cc-panel-title')) need += Math.min(k.scrollWidth, 2 * (parseFloat(getComputedStyle(k).fontSize) || 11));
          else if (!k.classList.contains('cc-panel-meta')) need += k.offsetWidth;
        }
        compact = need > inner + 0.5;
      }
      if (compact) host.setAttribute('data-cd-pills', 'icon');
      if (group) {
        const text = compact ? (group.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
        if (text) group.setAttribute('title', text);
        else group.removeAttribute('title');
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(fit);
    ro.observe(head);
    // pill texts change without a resize of the header ("74 %" → "75 %", "1 problem" → "2 problems")
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(fit);
    mo?.observe(right, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  }, [host, active, sig]);
}

/**
 * Watches the freshness of a live widget without re-rendering the frame every second: it re-renders with the
 * shared coarse clock and reports only changes ("As of" timestamp or null).
 */
function StaleWatcher({ tsRef, intervalMs, onChange }: { tsRef: { current: number | null }; intervalMs: number; onChange: (ts: number | null) => void }) {
  const ts = tsRef.current;
  const stale = useIsStale(ts, intervalMs);
  const last = useRef<number | null>(null);
  const value = stale ? ts : null;
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      onChange(value);
    }
  });
  useEffect(() => () => onChange(null), [onChange]);
  return null;
}

interface BodyProps {
  def: WidgetType;
  item: WidgetItem;
  settings: Record<string, unknown>;
  variant: string;
  range: WidgetRenderProps['range'];
  rangeAdjusted: boolean;
  interactive: boolean;
  navigable: boolean;
  w: number;
  h: number;
  cols: number;
  device: Device;
  availability: Availability;
  setHeaderExtra: WidgetRenderProps['setHeaderExtra'];
  setLive: WidgetRenderProps['setLive'];
  setStatus: NonNullable<WidgetRenderProps['setStatus']>;
}

/** The widget component itself; memoised so frame state changes (live, stale, extras) do not re-render it. */
const WidgetBody = memo(function WidgetBody({ def, w, h, cols, ...rest }: BodyProps) {
  const size = useMemo(() => ({ w, h, cols }), [w, h, cols]);
  const C = def.Component;
  return <C {...rest} size={size} />;
});

// ---------------------------------------------------------------------------------------------------------------

class WidgetErrorBoundary extends Component<{ resetKey: unknown; interactive: boolean; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[dashboards] widget failed to render', error, info.componentStack);
  }
  componentDidUpdate(prev: { resetKey: unknown }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <ErrorState
        className="h-full overflow-hidden"
        title={t('This widget could not be displayed')}
        reason={t('An error occurred while drawing it. The rest of the dashboard is not affected.')}
        detail={String(error.message || error.name).slice(0, 200)}
        onRetry={this.props.interactive ? () => this.setState({ error: null }) : undefined}
      />
    );
  }
}

/** Placeholder for a widget type this version does not know (§5.4.3, import of newer files). Kept, never removed. */
function UnknownFrame(p: WidgetFrameProps) {
  const { item } = p;
  const app = useAppearance(p.baseAppearance, item.appearance);
  const title = item.title ? item.title : undefined;
  return (
    <div className={`cd-fw ${p.className ?? ''}`} data-cd-type={item.type} data-cd-unknown="1" style={p.style ? { ...app.vars, ...p.style } : app.vars}>
      <Panel className="cd-frame" title={title} headless={!title} bodyClassName="cd-frame-body">
        <div className="cd-content cd-unknown" role="note">
          <Puzzle className="cd-unknown-icon" aria-hidden />
          <span className="cd-unknown-title">{t('Unknown widget ‘{type}’', { type: item.type })}</span>
          {(p.size.h > 1 || p.size.w > 2) && <span className="cd-unknown-text">{t('This version of the Command Center does not know this widget type. Its settings are kept.')}</span>}
        </div>
      </Panel>
    </div>
  );
}
