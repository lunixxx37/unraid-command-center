// "Start from a template" (spec §3.3, §3.5): Blank plus the seven templates. Choosing one creates the dashboard
// immediately and opens the editor (no naming dialog). Each card: blueprint, name, widget count and availability
// on this server ("all available" / "<n> unavailable" with the list / "checking …"). Templates with unavailable
// widgets are still offered.
import { forwardRef, useMemo } from 'react';
import { LoaderCircle, Plus } from 'lucide-react';
import { Tip } from '@/components/ui';
import { t, tn } from '@/i18n';
import { TEMPLATES, templateDisplayName, type TemplateId } from '../templates';
import { useDocsAvailability } from './availability';
import { Blueprint } from './Blueprint';
import { widgetsLabel } from './format';

export interface TemplateGalleryProps {
  /** no dashboards yet: larger cards, 4 per row */
  large: boolean;
  busy: TemplateId | null;
  disabled?: boolean;
  onPick: (id: TemplateId) => void;
}

export const TemplateGallery = forwardRef<HTMLDivElement, TemplateGalleryProps>(function TemplateGallery({ large, busy, disabled, onPick }, ref) {
  const docs = useMemo(() => TEMPLATES.filter((tp) => tp.id !== 'blank').map((tp) => ({ id: tp.id, doc: tp.doc })), []);
  const avail = useDocsAvailability(docs);
  const locked = !!busy || !!disabled;
  return (
    <div ref={ref} className="cd-m-tpls" data-large={large ? '1' : undefined} role="list" aria-label={t('Templates')}>
      <div role="listitem" className="flex">
        <button type="button" className="cd-m-tpl w-full" data-blank="1" data-template="blank" disabled={locked} aria-busy={busy === 'blank' || undefined} onClick={() => onPick('blank')}>
          {busy === 'blank' ? <LoaderCircle className="cd-m-spin size-[1.125rem]" aria-hidden /> : <Plus className="size-[1.125rem]" aria-hidden />}
          {templateDisplayName('blank')}
        </button>
      </div>
      {TEMPLATES.filter((tp) => tp.id !== 'blank').map((tp) => {
        const a = avail[tp.id];
        const n = a?.unavailable.size ?? 0;
        const state = !a?.ready ? t('checking …') : n ? tn(n, '{n} unavailable', '{n} unavailable') : t('all available');
        const name = templateDisplayName(tp.id);
        return (
          <div role="listitem" key={tp.id} className="flex">
            <button
              type="button"
              className="cd-m-tpl w-full"
              data-template={tp.id}
              disabled={locked}
              aria-busy={busy === tp.id || undefined}
              aria-label={t('Create from template ‘{name}’: {widgets}, {state}', { name, widgets: widgetsLabel(tp.widgets), state: n ? `${state} (${a.names.join(', ')})` : state })}
              onClick={() => onPick(tp.id)}
            >
              <div className="cd-m-tpl-thumb">
                <Blueprint doc={tp.doc} unavailable={a?.unavailable} size="template" />
                {busy === tp.id && (
                  <div className="cd-m-tpl-busy">
                    <LoaderCircle className="cd-m-spin size-[1.125rem]" aria-hidden />
                  </div>
                )}
              </div>
              <div className="cd-m-tpl-body">
                <span className="cd-m-tpl-name">{name}</span>
                <span className="cd-m-tpl-meta">
                  <span className="num">{widgetsLabel(tp.widgets)}</span>
                  <span aria-hidden>·</span>
                  {n > 0 ? (
                    <Tip content={a.names.join(', ')}>
                      <span className="text-fg-2 underline decoration-dotted underline-offset-2">{state}</span>
                    </Tip>
                  ) : (
                    <span>{state}</span>
                  )}
                </span>
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
});
