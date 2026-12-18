// Edit mode: edit bar, settings popover, widget catalog (drawer), error boundary per widget.
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Plus, RotateCcw, Save, X } from 'lucide-react';
import { Button, Drawer, ErrorState, Panel, Pill, Toggle } from '@/components/ui';
import { useVisible } from '@/lib/hooks';
import { t } from '@/i18n';
import { CATALOG, GROUPS, sizeFor, type WidgetDef } from './catalog';
import { settingValue, type Opt, type SettingDef } from './kit';
import { profileLabel, type WidgetSettings } from './layouts';

// ---------- Edit bar ----------
export function EditBar({ profiles, profileKey, onProfile, onSaveAs, onAdd, onReset, onDiscard, onSave, saving, kiosk }: { profiles: { key: string; name: string }[]; profileKey: string; onProfile: (k: string) => void; onSaveAs: () => void; onAdd: () => void; onReset: () => void; onDiscard: () => void; onSave: () => void; saving: boolean; kiosk: boolean }) {
  return (
    <div className="mb-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--cc-radius-lg)] bg-accent-bg px-3 py-1.5 text-sm text-fg-1" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-accent)' }} role="region" aria-label={t('Edit mode')}>
      <GripVertical className="size-[1.125rem] text-accent-fg" aria-hidden />
      <b className="font-medium">{t('Edit mode')}</b>
      <span className="hidden text-fg-3 xl:inline">{t('Drag widgets, resize them at the corner, configure them with the gear icon or hide them. Keyboard: Space grabs, arrow keys move, Shift+arrow resizes, Delete hides.')}</span>
      <span className="flex-1" />
      <label className="flex items-center gap-2">
        <span className="label-micro">{t('Profile')}</span>
        {kiosk ? (
          <Pill tone="accent" icon={false}>{t('Wall (kiosk)')}</Pill>
        ) : (
          <select className="cc-input !h-8 !w-auto pr-7" value={profileKey} onChange={(e) => (e.target.value === '__new' ? onSaveAs() : onProfile(e.target.value))} aria-label={t('Layout profile')}>
            {profiles.map((p) => <option key={p.key} value={p.key}>{profileLabel(p.key, p.name)}</option>)}
            <option value="__new">{t('Save as new profile …')}</option>
          </select>
        )}
      </label>
      <Button icon={<Plus />} onClick={onAdd}>{t('Add widget')}</Button>
      <Button variant="tertiary" icon={<RotateCcw />} onClick={onReset}>{t('Reset to default')}</Button>
      <Button variant="tertiary" icon={<X />} onClick={onDiscard}>{t('Discard')}</Button>
      <Button variant="primary" icon={<Save />} onClick={onSave} disabled={saving}>{t('Save')}</Button>
    </div>
  );
}

// ---------- Settings popover ----------
/** Static option labels are English source strings and are translated here; option functions return translated labels. */
function optsOf(o: Opt[] | (() => Opt[])): Opt[] {
  return typeof o === 'function' ? o() : o.map((x) => ({ ...x, label: t(x.label) }));
}

export function SettingsPopover({ anchor, def, values, onChange, onClose }: { anchor: HTMLElement; def: WidgetDef; values: WidgetSettings; onChange: (key: string, v: unknown) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const w = ref.current?.offsetWidth ?? 288;
    const h = ref.current?.offsetHeight ?? 200;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
    const top = r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6;
    setPos({ left, top });
  }, [anchor]);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        anchor.focus();
      }
    };
    document.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    ref.current?.querySelector<HTMLElement>('select, input, button')?.focus();
    return () => {
      document.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor, onClose]);
  return createPortal(
    <div ref={ref} className="ov-pop cc-popover" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }} role="group" aria-label={t('Settings for {title}', { title: t(def.title) })}>
      <div className="mb-2.5 flex items-center gap-2">
        <span className="label-micro">{t('Settings')} · {t(def.title)}</span>
        <button className="cc-iconbtn ml-auto !size-6" aria-label={t('Close')} onClick={onClose}><X /></button>
      </div>
      <div className="flex flex-col gap-3">
        {(def.settings ?? []).map((sd) => <Field key={sd.key} sd={sd} value={settingValue(values, sd)} onChange={(v) => onChange(sd.key, v)} />)}
      </div>
    </div>,
    document.body,
  );
}

function Field({ sd, value, onChange }: { sd: SettingDef; value: unknown; onChange: (v: unknown) => void }) {
  if (sd.kind === 'toggle') return <Toggle checked={!!value} onChange={onChange} label={t(sd.label)} />;
  if (sd.kind === 'select')
    return (
      <label className="flex flex-col gap-1.5">
        <span className="label-micro">{t(sd.label)}</span>
        <select className="cc-input" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {optsOf(sd.options).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    );
  const sel = (value as string[]) ?? [];
  const opts = optsOf(sd.options);
  const full = sd.max !== undefined && sel.length >= sd.max;
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="label-micro mb-1.5">
        {t(sd.label)}
        {sd.max ? <span className="num ml-1.5 normal-case tracking-normal">{sel.length}/{sd.max}</span> : null}
      </legend>
      {opts.length === 0 && <span className="text-xs text-fg-3">{t('No data yet. Options appear as soon as the source reports.')}</span>}
      <div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
        {opts.map((o) => {
          const on = sel.includes(o.value);
          return (
            <label key={o.value} className={`flex items-center gap-2 rounded-[var(--cc-radius-sm)] px-1 py-0.5 text-sm ${!on && full ? 'opacity-45' : 'cursor-pointer hover:bg-surface-2'}`}>
              <input type="checkbox" className="accent-[var(--cc-accent)]" checked={on} disabled={!on && full} onChange={() => onChange(on ? sel.filter((x) => x !== o.value) : [...sel, o.value])} />
              <span className="truncate text-fg-2">{o.label}</span>
            </label>
          );
        })}
      </div>
      {sd.key === 'services' && <span className="text-2xs text-fg-3">{t('No selection = all services, failing ones first.')}</span>}
    </fieldset>
  );
}

// ---------- Catalog (drawer) ----------
const PREVIEW_W = 11; // rem
const PREVIEW_H = 6.5; // rem

function Preview({ def }: { def: WidgetDef }) {
  const [ref, visible] = useVisible<HTMLDivElement>();
  const [w, h] = def.def;
  const innerW = w * 7.25 - 0.75; // rem at 16 columns / 1920 px
  const innerH = h * 4.25 - 0.75;
  const scale = Math.min(PREVIEW_W / innerW, PREVIEW_H / innerH);
  const C = def.Comp;
  return (
    <div ref={ref} className="ov-preview flex-none" style={{ width: `${PREVIEW_W}rem`, height: `${PREVIEW_H}rem` }} aria-hidden inert>
      {visible && (
        <div className="@container/w" style={{ width: `${innerW}rem`, height: `${innerH}rem`, transform: `scale(${scale})` }}>
          <WidgetBoundary title={t(def.title)}>
            <C id={`preview:${def.id}`} s={{}} editing rows={h} cols={w} />
          </WidgetBoundary>
        </div>
      )}
    </div>
  );
}

export function CatalogDrawer({ open, onClose, placed, cols, onAdd, onDragType }: { open: boolean; onClose: () => void; placed: Set<string>; cols: number; onAdd: (id: string) => void; onDragType: (id: string | null) => void }) {
  return (
    <Drawer open={open} onClose={onClose} title={t('Add widget')} width="36rem">
      <p className="mb-4 text-sm text-fg-3">{t('Click to add the widget at the first free position. On large screens you can also drag it straight into the grid.')}</p>
      {GROUPS.map((g) => (
        <section key={g} className="mb-5">
          <h3 className="label-micro mb-2">{t(g)}</h3>
          <div className="flex flex-col gap-2">
            {CATALOG.filter((d) => d.group === g).map((d) => {
              const isPlaced = placed.has(d.id);
              const multi = !!d.settings?.length;
              const disabled = isPlaced && !multi;
              const na = d.unavailable?.() ?? null;
              const sz = sizeFor(d, cols);
              return (
                <div
                  key={d.id}
                  className={`cc-panel-inset flex items-center gap-3 p-2.5 ${disabled ? 'opacity-60' : 'cursor-grab hover:border-line-3'}`}
                  draggable={!disabled}
                  data-rgl-draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', d.id);
                    e.dataTransfer.effectAllowed = 'copy';
                    onDragType(d.id);
                  }}
                  onDragEnd={() => onDragType(null)}
                >
                  <Preview def={d} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-medium text-fg-1">{t(d.title)}</span>
                      {isPlaced && <Pill tone="accent" icon={false}>{t('placed')}</Pill>}
                      {na && <Pill tone="na" tip={na}>{t('unavailable')}</Pill>}
                    </div>
                    <p className="mt-0.5 text-xs text-fg-3">{t(d.desc)}</p>
                    <p className="num mt-1 text-2xs text-fg-3">{t('{w} × {h} · min. {minW} × {minH}', { w: sz.w, h: sz.h, minW: sz.minW, minH: sz.minH })}{multi ? ` · ${t('can be placed more than once')}` : ''}</p>
                  </div>
                  <Button size="sm" icon={<Plus />} disabled={disabled} onClick={() => onAdd(d.id)} title={disabled ? t('Already placed and has no settings') : undefined}>
                    {t('Add')}
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </Drawer>
  );
}

// ---------- Error boundary ----------
export class WidgetBoundary extends Component<{ title: string; children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  render() {
    if (this.state.err)
      return (
        <Panel title={this.props.title} className="h-full">
          <ErrorState title={t('Widget could not be rendered')} reason={t('The other widgets are not affected.')} detail={this.state.err.message} onRetry={() => this.setState({ err: null })} />
        </Panel>
      );
    return this.props.children;
  }
}
