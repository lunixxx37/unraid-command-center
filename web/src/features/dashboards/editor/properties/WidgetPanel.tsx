// Panel for one widget (spec §5.6.1) and for a multi-selection (§5.6.6).
// One widget: header (icon tile, type name, location, "Reset widget to defaults") · frame strip · tabs General /
// Appearance / Data / Visualization (tabs without content are omitted) · source footer.
// Several items: "3 widgets" with the types as chips · shared frame strip · Arrange · the tabs common to all.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, Boxes, MoveHorizontal, MoveVertical, Puzzle, RotateCcw } from 'lucide-react';
import { Button, IconButton, Menu, type MenuEntry } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor, itemName } from '../store';
import { getWidgetType, widgetsByCategory } from '../../widgets/registry';
import type { Appearance, Design, SectionItem, WidgetItem } from '../../model/types';
import type { FoundItem } from '../../model/traverse';
import { FrameStrip } from './FrameStrip';
import { GeneralTab } from './GeneralTab';
import { AppearanceTab } from './AppearanceTab';
import { SettingsTab, hasVariantChoice, settingsFor, type WidgetTarget } from './SettingsTab';
import { SourceFooter, replaceWidget } from './SourceFooter';
import { PanelTabs } from './controls';
import { PanelBody, PanelHeader, Section } from './parts';
import { CATEGORY_LABEL, mergedSettings, panelMemory, variantOf } from './shared';

type TabId = 'general' | 'appearance' | 'data' | 'viz';
const TAB_LABEL: Record<TabId, string> = { general: 'General', appearance: 'Appearance', data: 'Data', viz: 'Visualization' };

function toTarget(item: WidgetItem): WidgetTarget | null {
  const def = getWidgetType(item.type);
  if (!def) return null;
  return { id: item.id, item, def, settings: mergedSettings(def, item), variant: variantOf(def, item) };
}

/** Tabs that have content for these targets (§5.6.1 "Tabs without content are omitted"). */
function availableTabs(targets: WidgetTarget[], allWidgets: boolean): TabId[] {
  const out: TabId[] = [];
  if (allWidgets && targets.length) out.push('general');
  out.push('appearance');
  if (allWidgets && settingsFor(targets, 'data').length) out.push('data');
  if (allWidgets && (settingsFor(targets, 'viz').length || hasVariantChoice(targets))) out.push('viz');
  return out;
}

function useTab(memKey: string, tabs: TabId[]): [TabId, (t: TabId) => void] {
  const mem = panelMemory(memKey);
  const initial = (tabs.includes(mem.tab as TabId) ? mem.tab : tabs[0]) as TabId;
  const [tab, setTab] = useState<TabId>(initial);
  useEffect(() => {
    // another widget type selected: restore its remembered tab
    const m = panelMemory(memKey);
    setTab((tabs.includes(m.tab as TabId) ? m.tab : tabs[0]) as TabId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memKey]);
  const cur = tabs.includes(tab) ? tab : tabs[0];
  return [
    cur,
    (next: TabId) => {
      panelMemory(memKey).tab = next;
      setTab(next);
    },
  ];
}

// ---------------------------------------------------------------------------------------------------------------

export function WidgetPanel({ found, design }: { found: FoundItem & { item: WidgetItem }; design: Design }) {
  const item = found.item;
  const dashboardId = useEditor((s) => s.id);
  const target = useMemo(() => toTarget(item), [item]);
  const idBase = useId();
  const memKey = `widget:${item.type}`;
  const tabs = useMemo(() => (target ? availableTabs([target], true) : (['appearance'] as TabId[])), [target]);
  const [tab, setTab] = useTab(memKey, tabs);

  if (!target) return <UnknownWidget item={item} />;
  const def = target.def;
  const title = itemName(item);
  const secTitle = found.section.title?.trim() || t('Untitled section');
  const location = found.group
    ? t('{category} · group ‘{group}’', { category: t(CATEGORY_LABEL[def.category]), group: itemName(found.group) })
    : t('{category} · section ‘{section}’', { category: t(CATEGORY_LABEL[def.category]), section: secTitle });
  const Icon = def.icon;
  const isDefault = item.title === null && !item.description && !item.header && !item.link && !item.variant && !item.appearance && !Object.keys(item.settings ?? {}).length;

  return (
    <>
      <PanelHeader
        icon={<Icon />}
        title={title}
        sub={title !== t(def.name) ? `${t(def.name)} · ${location}` : location}
        actions={
          <IconButton
            label={t('Reset widget to defaults')}
            disabled={isDefault}
            onClick={() =>
              useEditor
                .getState()
                .updateWidget(item.id, { title: null, description: undefined, header: undefined, link: undefined, variant: undefined, settings: {}, appearance: undefined }, { name: t('Reset ‘{name}’ to defaults', { name: title }) })
            }
          >
            <RotateCcw />
          </IconButton>
        }
      />
      <FrameStrip ids={[item.id]} name={title} />
      <div className="flex-none border-b border-line-1 px-4 py-2.5">
        <PanelTabs idBase={idBase} label={t('Widget settings')} value={tab} tabs={tabs.map((v) => ({ value: v, label: t(TAB_LABEL[v]) }))} onChange={setTab} />
      </div>
      <PanelBody key={`${item.id}:${tab}`} memoryKey={`${memKey}:${tab}`} id={`${idBase}-panel`} labelledBy={`${idBase}-tab-${tab}`}>
        {tab === 'general' && <GeneralTab targets={[target]} memoryKey={memKey} />}
        {tab === 'appearance' && <AppearanceTab items={[item]} inherited={[found.group?.appearance]} design={design} memoryKey={memKey} dashboardId={dashboardId} />}
        {(tab === 'data' || tab === 'viz') && <SettingsTab targets={[target]} tab={tab} memoryKey={memKey} design={design} dashboardId={dashboardId} />}
      </PanelBody>
      <SourceFooter def={def} settings={target.settings} variant={target.variant} id={item.id} />
    </>
  );
}

function UnknownWidget({ item }: { item: WidgetItem }) {
  const readOnly = useEditor((s) => !!s.versionPreview);
  const [picker, setPicker] = useState(false);
  const replaceRef = useRef<HTMLButtonElement>(null);
  // "Replace …" (§12.2, §15, R4): any widget type, grouped by category; keeps id, place, title and appearance
  const entries = useMemo<MenuEntry[]>(() => {
    const out: MenuEntry[] = [];
    const byCat = widgetsByCategory();
    for (const [cat, defs] of Object.entries(byCat) as [keyof typeof CATEGORY_LABEL, typeof byCat[keyof typeof byCat]][]) {
      if (!defs.length) continue;
      out.push({ kind: 'heading', id: `h-${cat}`, label: t(CATEGORY_LABEL[cat]) });
      for (const d of defs) out.push({ id: d.type, label: t(d.name), onSelect: () => replaceWidget(item.id, d.type) });
    }
    return out;
  }, [item.id]);
  return (
    <>
      <PanelHeader icon={<Puzzle />} tone="neutral" title={t('Unknown widget ‘{type}’', { type: item.type })} sub={t('This widget type is not available in this version.')} />
      <FrameStrip ids={[item.id]} />
      <div className="flex flex-col gap-3 px-4 py-4 text-xs text-fg-2">
        <p>{t('Its settings are kept unchanged, so a newer version can show it again.')}</p>
        <div className="flex flex-wrap gap-2">
          <Button ref={replaceRef} size="sm" disabled={readOnly} aria-haspopup="menu" aria-expanded={picker} onClick={() => setPicker((o) => !o)}>
            {t('Replace …')}
          </Button>
          <Menu open={picker} onClose={() => setPicker(false)} anchor={replaceRef} items={entries} label={t('Replace with')} width="16rem" />
          <Button size="sm" variant="danger" disabled={readOnly} onClick={() => useEditor.getState().removeItems([item.id])}>
            {t('Remove')}
          </Button>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------

/** `inherited[i]`: the appearance items[i] inherits from its group (members only), index-aligned with `items`. */
export function MultiPanel({ items, design, inherited }: { items: SectionItem[]; design: Design; inherited?: readonly (Appearance | undefined)[] }) {
  const dashboardId = useEditor((s) => s.id);
  const idBase = useId();
  const widgets = items.filter((i): i is WidgetItem => i.kind === 'widget');
  const allWidgets = widgets.length === items.length;
  const targets = useMemo(() => (allWidgets ? widgets.map(toTarget).filter((x): x is WidgetTarget => !!x) : []), [items, allWidgets]); // eslint-disable-line react-hooks/exhaustive-deps
  const known = allWidgets && targets.length === widgets.length;
  const tabs = useMemo(() => availableTabs(targets, known), [targets, known]);
  const memKey = 'multi';
  const [tab, setTab] = useTab(memKey, tabs);
  const ids = items.map((i) => i.id);

  // type chips: "CPU Usage × 2"
  const chips = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of items) {
      const name = it.kind === 'group' ? t('Widget group') : getWidgetType(it.type) ? t(getWidgetType(it.type)!.name) : it.type;
      m.set(name, (m.get(name) ?? 0) + 1);
    }
    return [...m.entries()];
  }, [items]);

  const st = useEditor.getState;
  const arrange: { id: 'top' | 'left' | 'same-width' | 'same-height' | 'distribute'; label: string; icon: React.ReactNode; min: number }[] = [
    { id: 'top', label: t('Align top'), icon: <AlignStartHorizontal />, min: 2 },
    { id: 'left', label: t('Align left'), icon: <AlignStartVertical />, min: 2 },
    { id: 'same-width', label: t('Same width'), icon: <MoveHorizontal />, min: 2 },
    { id: 'same-height', label: t('Same height'), icon: <MoveVertical />, min: 2 },
    { id: 'distribute', label: t('Distribute in a row'), icon: <AlignHorizontalSpaceAround />, min: 3 },
  ];

  return (
    <>
      <PanelHeader
        icon={<Boxes />}
        title={allWidgets ? tn(items.length, '{n} widget', '{n} widgets') : tn(items.length, '{n} item', '{n} items')}
        sub={
          <span className="flex flex-wrap gap-1 pt-0.5">
            {chips.map(([name, n]) => (
              <span key={name} className="inline-flex h-4 items-center gap-1 rounded-[var(--cc-radius-xs)] bg-bg-2 px-1.5 text-2xs text-fg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }}>
                {name}
                {n > 1 && <span className="num text-fg-3">× {n}</span>}
              </span>
            ))}
          </span>
        }
      />
      <FrameStrip ids={ids} />
      <Section memoryKey={memKey} title={t('Arrange')}>
        <div className="grid grid-cols-2 gap-1.5">
          {arrange.map((a) => (
            <Button
              key={a.id}
              size="sm"
              variant="tertiary"
              className={`justify-start [&>svg]:size-3.5 ${a.id === 'distribute' ? 'col-span-2' : ''}`}
              icon={a.icon}
              disabled={items.length < a.min}
              title={items.length < a.min ? t('Needs at least {n} items', { n: a.min }) : undefined}
              onClick={() => st().align(ids, a.id)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      </Section>
      <div className="flex-none border-b border-line-1 px-4 py-2.5">
        <PanelTabs idBase={idBase} label={t('Shared settings')} value={tab} tabs={tabs.map((v) => ({ value: v, label: t(TAB_LABEL[v]) }))} onChange={setTab} />
      </div>
      <PanelBody key={`${ids.join(',')}:${tab}`} memoryKey={`${memKey}:${tab}`} id={`${idBase}-panel`} labelledBy={`${idBase}-tab-${tab}`}>
        {tab === 'general' && known && <GeneralTab targets={targets} memoryKey={memKey} />}
        {tab === 'appearance' && <AppearanceTab items={items} inherited={inherited} design={design} memoryKey={memKey} dashboardId={dashboardId} />}
        {(tab === 'data' || tab === 'viz') && known && <SettingsTab targets={targets} tab={tab} memoryKey={memKey} design={design} dashboardId={dashboardId} />}
        <p className="px-4 py-3 text-2xs text-fg-3">{t('Only settings that all selected items share are shown. Changes apply to all of them.')}</p>
      </PanelBody>
    </>
  );
}
