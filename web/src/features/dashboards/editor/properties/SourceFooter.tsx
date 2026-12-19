// Source footer of a widget (spec §5.6.1, §6.5, §7.2, §15): status dot in its shape, source name, state word and
// interval. Unavailable: hatched with the reason; error: crit text with "Retry"; checking: neutral.
// Availability actions (§7.2 "one row 'Replace with …' offers the related widget when one exists"): a row above
// the footer with "Replace with ‘<type>’" (Availability.action.replaceWith, else `instead`) and the action's app
// link (e.g. Geo-IP settings; the editor's leave guard applies when it is followed).
import { Link } from 'react-router';
import { Replace, RotateCw } from 'lucide-react';
import { Button, Dot, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { useSources } from '../../data/sources';
import { useAvailability } from '../../widgets/availability';
import { getWidgetType } from '../../widgets/registry';
import type { Availability, WidgetType } from '../../widgets/types';
import { useEditor, itemName } from '../store';
import * as ops from '../ops';
import { findItem } from '../../model/traverse';
import { focusPropertiesPanel, formatInterval, opsCtx } from './shared';
import { announce } from '../announcer';
import { focusCanvasItem } from '../canvas/keyboard';

/** In-app route of an availability action (only same-origin paths). */
function actionPath(a: Availability['action']): string | undefined {
  const to = a?.to;
  return typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') ? to : undefined;
}

/** Widget type offered by "Replace with …": the action's replacement, else the "Instead" suggestion. */
export function replacementOf(a: Availability, current: string): WidgetType | undefined {
  if (a.state !== 'unavailable' && a.state !== 'not-collected' && a.state !== 'limited' && !a.action?.replaceWith) return undefined;
  const type = a.action?.replaceWith ?? (a.state === 'limited' ? undefined : a.instead);
  if (!type || type === current) return undefined;
  return getWidgetType(type);
}

/** Replace a widget by another type, keeping place, title and appearance (one undo step). */
export function replaceWidget(id: string, type: string): void {
  const st = useEditor.getState();
  const doc = st.doc;
  const def = getWidgetType(type);
  if (!doc || !def) return;
  const name = itemName(findItem(doc, id)?.item);
  st.apply(t('Replace ‘{name}’ with ‘{type}’', { name, type: t(def.name) }), (d) => ops.replaceWidgetType(d, id, type, opsCtx(st.device)), { select: [id] });
  // the button that was used disappears with the replaced type: hand focus to the panel and say what happened (A11Y-6)
  announce(t('Replaced ‘{name}’ with ‘{type}’.', { name, type: t(def.name) }));
  requestAnimationFrame(() => {
    if (!focusPropertiesPanel()) focusCanvasItem(id);
  });
}

function ActionRow({ id, a, def }: { id?: string; a: Availability; def: WidgetType }) {
  const readOnly = useEditor((s) => !!s.versionPreview);
  const repl = id ? replacementOf(a, def.type) : undefined;
  const to = actionPath(a.action);
  if (!repl && !to) return null;
  return (
    <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line-1 bg-bg-1 px-4 py-2">
      {repl && id && (
        <Button size="sm" icon={<Replace aria-hidden />} disabled={readOnly} onClick={() => replaceWidget(id, repl.type)}>
          {t('Replace with ‘{type}’', { type: t(repl.name) })}
        </Button>
      )}
      {to && a.action && (
        <Link className="cc-link text-xs" to={to}>
          {t(a.action.label)}
        </Link>
      )}
    </div>
  );
}

export function SourceFooter({ def, settings, variant, id }: { def: WidgetType; settings: Record<string, unknown>; variant: string; /** widget id: enables "Replace with …" */ id?: string }) {
  const a = useAvailability(def, settings, variant);
  return (
    <>
      <ActionRow id={id} a={a} def={def} />
      <SourceLine def={def} a={a} />
    </>
  );
}

function SourceLine({ def, a }: { def: WidgetType; a: Availability }) {
  const { byId, reload } = useSources();
  const primary = def.sources[0] ? byId.get(def.sources[0]) : undefined;
  const base = 'flex h-8 flex-none items-center gap-2 border-t border-line-1 px-4 text-2xs';

  if (!def.sources.length) {
    return (
      <footer className={`${base} bg-bg-1 text-fg-3`}>
        <Dot tone="off" />
        <span className="truncate">{t('No data source · content is set in the panel')}</span>
      </footer>
    );
  }

  const name = t(def.sourceLabel);
  const tip = def.sources.join(', ');
  if (a.state === 'unavailable' || a.state === 'not-collected') {
    const reason = a.reason ? t(a.reason, a.reasonArgs) : primary?.reason;
    return (
      <footer className={`${base} hatch text-fg-2`} role="status">
        <Dot tone="na" />
        <Tip content={reason ?? tip}>
          <span className="min-w-0 truncate">
            <span className="text-fg-1">{t('Source: {source}', { source: name })}</span> · {a.state === 'not-collected' ? t('not collected') : t('not provided')}
            {reason && <span className="sr-only"> · {reason}</span>}
          </span>
        </Tip>
      </footer>
    );
  }
  if (a.state === 'error' || primary?.state === 'error') {
    return (
      <footer className={`${base} bg-bg-1 text-crit-fg`} role="status">
        <Dot tone="crit" />
        <Tip content={primary?.reason ?? tip}>
          <span className="min-w-0 flex-1 truncate">
            {t('Source: {source}', { source: name })} · {t('not responding')}
          </span>
        </Tip>
        <button type="button" onClick={reload} className="inline-flex flex-none items-center gap-1 rounded-[var(--cc-radius-xs)] px-1 text-accent-fg hover:underline">
          <RotateCw className="size-3" aria-hidden />
          {t('Retry')}
        </button>
      </footer>
    );
  }
  if (a.state === 'checking') {
    return (
      <footer className={`${base} bg-bg-1 text-fg-3`}>
        <Dot tone="off" />
        <span className="truncate">
          {t('Source: {source}', { source: name })} · {t('checking …')}
        </span>
      </footer>
    );
  }
  const interval = primary?.intervalMs ?? def.intervalMs;
  const limited = a.state === 'limited' || primary?.state === 'degraded' || primary?.state === 'stale';
  return (
    <footer className={`${base} bg-bg-1 text-fg-3`}>
      <Dot tone={limited ? 'warn' : 'ok'} />
      <Tip content={limited && (a.reason || primary?.reason) ? (a.reason ? t(a.reason, a.reasonArgs) : primary?.reason) : tip}>
        <span className="min-w-0 truncate">
          <span className="text-fg-2">{t('Source: {source}', { source: name })}</span> · {limited ? t('limited') : t('active')}
          {interval ? (
            <>
              {' · '}
              <span className="num">{formatInterval(interval)}</span>
            </>
          ) : null}
        </span>
      </Tip>
    </footer>
  );
}
