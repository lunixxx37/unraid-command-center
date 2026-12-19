// Tab "Appearance" (spec §5.6.4): per-widget overrides of the dashboard design. Every value defaults to "Theme"
// and then follows the design. Used for one widget, a multi-selection (shared values, "Mixed") and a group
// (the group's appearance applies to its members; a member's own values win, §5.5).
// Not customisable by design: hatching, status colours, the live mark on live widgets, the focus ring.
import { ColorField, FontSelect, IconPicker, Select, Slider, SpacingControl, type SelectOption } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor, itemName } from '../store';
import * as ops from '../ops';
import { PADDING_PX } from '../../model/theme';
import type { Appearance, Design, FontId, ItemId, SectionItem } from '../../model/types';
import { SegField, segFits } from './controls';
import { Row, Section } from './parts';
import { concreteColor, isBareItem, isMixed, panelContrast, patchAppearance, rolesOf, shared, themeSwatches, useRecentColors, type Mixed } from './shared';
import { getWidgetType } from '../../widgets/registry';
import { effectiveSurfaceOpacity } from '../../render';

type Key = keyof Appearance;
const THEME = '__theme';

/**
 * `inherited[i]` is the appearance items[i] inherits (its group's, for a group member; index-aligned with `items`).
 * The renderer merges it under the item's own values (mergeAppearance), so the inherited opacity comes from there.
 */
export function AppearanceTab({ items, design, memoryKey, dashboardId, groupNote, inherited }: { items: SectionItem[]; design: Design; memoryKey: string; dashboardId: string | null; groupNote?: boolean; inherited?: readonly (Appearance | undefined)[] }) {
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const ids = items.map((i) => i.id);
  const get = <K extends Key>(k: K): Mixed<Appearance[K] | undefined> => shared(items.map((i) => i.appearance?.[k]));
  const modified = (k: Key) => items.some((i) => i.appearance?.[k] !== undefined);
  // widgets drawn without a panel in their variant (Spacer, Divider, Header, Text / Markdown off panel): the
  // surface values have nothing to apply to, so the section is replaced by a note (stored values are kept)
  const bareAll = items.length > 0 && items.every((i) => i.kind === 'widget' && isBareItem(getWidgetType(i.type), i));

  /** `patch` is the same for every item, or per item (index in `items`). */
  const write = (patch: Partial<Record<Key, unknown>> | ((index: number) => Partial<Record<Key, unknown>>), coalesce?: string) => {
    const patchOf = typeof patch === 'function' ? patch : () => patch;
    const st = useEditor.getState();
    const name = items.length === 1 ? t('Change appearance of ‘{name}’', { name: itemName(items[0]) }) : tn(items.length, 'Change appearance of {n} item', 'Change appearance of {n} items');
    st.apply(
      name,
      (doc) => {
        let next = doc;
        ids.forEach((id, i) => {
          const cur = findAppearance(next, id);
          next = ops.updateItem(next, id, { appearance: patchAppearance(cur, patchOf(i)) });
        });
        return next;
      },
      { coalesceKey: `appearance:${ids.join(',')}:${coalesce ?? Object.keys(patchOf(0)).join(',')}` },
    );
  };
  const reset = (...keys: Key[]) => write(Object.fromEntries(keys.map((k) => [k, undefined])));

  const colorField = (k: 'background' | 'borderColor' | 'textColor' | 'accent', label: string, themeValue: string, kind?: 'text' | 'marks') => {
    const v = get(k);
    const mixed = isMixed(v);
    const stored = mixed || v === 'transparent' ? null : ((v as string | undefined) ?? null);
    return (
      <ColorField
        label={label}
        className="w-full"
        value={stored}
        mixed={mixed}
        onChange={(c) => write({ [k]: c ?? undefined }, k)}
        swatches={themeSwatches(design, rolesOf(stored, themeValue, ...(k === 'background' ? ['role:panel'] : k === 'borderColor' ? ['role:border'] : [])))}
        themeColor={concreteColor(themeValue, design) ?? undefined}
        contrast={kind ? panelContrast(design, kind) : undefined}
        recent={recent}
        onRecent={pushRecent}
      />
    );
  };

  // ---- Surface
  const bg = get('background');
  const bgMode: string | null = isMixed(bg) ? null : bg === undefined ? THEME : bg === 'transparent' ? 'transparent' : 'custom';
  const opacity = get('opacity');
  // without an own value the surface follows its group's opacity (group members, merged under the own values by
  // the renderer) or else the dashboard's widget opacity (Design › Style › Widget surface)
  const inheritedList = items.map((_, i) => effectiveSurfaceOpacity(inherited?.[i], design));
  const fromGroup = items.map((_, i) => typeof inherited?.[i]?.opacity === 'number');
  const inheritedShared = shared(inheritedList);
  const inheritedOpacity = isMixed(inheritedShared) ? effectiveSurfaceOpacity(undefined, design) : inheritedShared;
  const opacityInherited = !isMixed(opacity) && opacity === undefined;
  const followsText = isMixed(inheritedShared)
    ? null
    : fromGroup.every(Boolean)
      ? t('Follows the group: {n} %', { n: inheritedOpacity })
      : fromGroup.some(Boolean)
        ? t('Follows the group or the dashboard: {n} %', { n: inheritedOpacity })
        : t('Follows the dashboard: {n} %', { n: inheritedOpacity });
  const borderWidth = get('borderWidth');
  const radius = get('radius');
  const shadow = get('shadow');
  // ---- Spacing
  const padding = get('padding');
  const padMode: string | null = isMixed(padding) ? null : padding === undefined ? THEME : typeof padding === 'object' ? 'custom' : padding;
  const designPad = PADDING_PX[design.padding];
  // ---- Text
  const font = get('font');
  const valueSize = get('valueSize');
  const titleStyle = get('titleStyle');
  const icon = get('icon');

  const valueSizeOptions: SelectOption[] = [
    { value: THEME, label: t('Theme'), hint: design.valueSize },
    { value: 'S', label: 'S' },
    { value: 'M', label: 'M' },
    { value: 'L', label: 'L' },
    { value: 'XL', label: 'XL' },
  ];

  return (
    <>
      {groupNote && <p className="border-b border-line-1 px-4 py-2.5 text-2xs text-fg-3">{t('These values apply to every member of the group. A member’s own values win.')}</p>}
      {bareAll ? (
        <p className="border-b border-line-1 px-4 py-2.5 text-2xs text-fg-3">{t('This variant has no panel surface. Background, border and shadow apply to the variants with a panel.')}</p>
      ) : (
      <Section memoryKey={memoryKey} title={t('Surface')}>
        <Row label={t('Background')} modified={modified('background')} onReset={() => reset('background')} stacked={!segFits([t('Theme'), t('Transparent'), t('Custom')])}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={bgMode}
              options={[
                { value: THEME, label: t('Theme') },
                { value: 'transparent', label: t('Transparent') },
                { value: 'custom', label: t('Custom') },
              ]}
              onChange={(m) => write({ background: m === THEME ? undefined : m === 'transparent' ? 'transparent' : design.roles.panel }, 'background')}
            />
          )}
        </Row>
        {bgMode === 'custom' && <Row label={t('Colour')}>{() => colorField('background', t('Background colour'), 'role:panel')}</Row>}
        <Row
          label={t('Opacity')}
          modified={modified('opacity')}
          onReset={() => reset('opacity')}
          help={
            <>
              {opacityInherited && bgMode !== 'transparent' && followsText && <span className="block font-medium text-fg-2">{followsText}</span>}
              {t('Applies to the surface only; content is never dimmed.')}
            </>
          }
        >
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Opacity')}
              className="w-full"
              min={20}
              max={100}
              step={5}
              unit="%"
              ticks={!isMixed(inheritedShared) && inheritedOpacity < 100 ? [inheritedOpacity, 100] : [100]}
              disabled={bgMode === 'transparent'}
              mixed={isMixed(opacity) || (opacityInherited && isMixed(inheritedShared))}
              value={isMixed(opacity) ? inheritedOpacity : (opacity ?? inheritedOpacity)}
              // the inherited value itself (group's, else dashboard's) is stored as "no override", per item, so the
              // item keeps following it; any other value is stored as the item's own
              onChange={(v) => write((i) => ({ opacity: v === inheritedList[i] ? undefined : v }), 'opacity')}
            />
          )}
        </Row>
        <Row label={t('Border colour')} modified={modified('borderColor')} onReset={() => reset('borderColor')}>
          {() => colorField('borderColor', t('Border colour'), 'role:border')}
        </Row>
        <Row label={t('Border width')} modified={modified('borderWidth')} onReset={() => reset('borderWidth')}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={isMixed(borderWidth) ? null : borderWidth === undefined ? THEME : String(borderWidth)}
              options={[
                { value: THEME, label: t('Theme') },
                { value: '0', label: '0' },
                { value: '1', label: '1' },
                { value: '2', label: t('{n} px', { n: 2 }) },
              ]}
              onChange={(v) => write({ borderWidth: v === THEME ? undefined : (Number(v) as 0 | 1 | 2) })}
            />
          )}
        </Row>
        <Row label={t('Radius')} modified={modified('radius')} onReset={() => reset('radius')}>
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Radius')}
              className="w-full"
              min={0}
              max={24}
              step={1}
              unit="px"
              ticks={[design.radius]}
              mixed={isMixed(radius)}
              value={isMixed(radius) ? design.radius : (radius ?? design.radius)}
              onChange={(v) => write({ radius: v })}
            />
          )}
        </Row>
        <Row label={t('Shadow')} modified={modified('shadow')} onReset={() => reset('shadow')} stacked={!segFits([t('Theme'), t('None'), t('Soft'), t('Raised')])}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={isMixed(shadow) ? null : (shadow ?? THEME)}
              options={[
                { value: THEME, label: t('Theme') },
                { value: 'none', label: t('None') },
                { value: 'soft', label: t('Soft') },
                { value: 'raised', label: t('Raised') },
              ]}
              onChange={(v) => write({ shadow: v === THEME ? undefined : v })}
            />
          )}
        </Row>
      </Section>
      )}

      <Section memoryKey={memoryKey} title={t('Spacing')}>
        <Row label={t('Padding')} modified={modified('padding')} onReset={() => reset('padding')}>
          {(lid) => (
            <Select
              labelledBy={lid}
              label={t('Padding')}
              className="w-full"
              value={padMode}
              placeholder={t('Mixed')}
              options={[
                { value: THEME, label: t('Theme'), hint: t('{n} px', { n: designPad }) },
                { value: 'compact', label: t('Compact'), hint: t('{n} px', { n: PADDING_PX.compact }) },
                { value: 'comfortable', label: t('Comfortable'), hint: t('{n} px', { n: PADDING_PX.comfortable }) },
                { value: 'custom', label: t('Custom') },
              ]}
              onChange={(v) => write({ padding: v === THEME ? undefined : v === 'custom' ? { t: designPad, r: designPad, b: designPad, l: designPad } : v }, 'padding')}
            />
          )}
        </Row>
        {padMode === 'custom' && !isMixed(padding) && typeof padding === 'object' && (
          <div className="flex justify-end">
            <SpacingControl label={t('Custom padding')} min={0} max={32} unit="px" value={padding} onChange={(v) => write({ padding: v }, 'padding')} />
          </div>
        )}
      </Section>

      <Section memoryKey={memoryKey} title={t('Text')}>
        <Row label={t('Text colour')} modified={modified('textColor')} onReset={() => reset('textColor')}>
          {() => colorField('textColor', t('Text colour'), 'role:text', 'text')}
        </Row>
        <Row label={t('Font')} modified={modified('font')} onReset={() => reset('font')}>
          {(lid) => (
            <FontSelect
              labelledBy={lid}
              label={t('Font')}
              className="w-full"
              value={isMixed(font) ? null : (font ?? 'theme')}
              placeholder={t('Mixed')}
              onChange={(f: FontId) => write({ font: f === 'theme' ? undefined : f })}
            />
          )}
        </Row>
        <Row label={t('Value size')} modified={modified('valueSize')} onReset={() => reset('valueSize')}>
          {(lid) => (
            <Select labelledBy={lid} label={t('Value size')} className="w-full" value={isMixed(valueSize) ? null : (valueSize ?? THEME)} placeholder={t('Mixed')} options={valueSizeOptions} onChange={(v) => write({ valueSize: v === THEME ? undefined : v })} />
          )}
        </Row>
        <Row label={t('Title style')} modified={modified('titleStyle')} onReset={() => reset('titleStyle')} stacked={!segFits([t('Theme'), t('Micro'), t('Sentence')])}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={isMixed(titleStyle) ? null : (titleStyle ?? THEME)}
              options={[
                { value: THEME, label: t('Theme') },
                { value: 'micro', label: t('Micro') },
                { value: 'sentence', label: t('Sentence') },
              ]}
              onChange={(v) => write({ titleStyle: v === THEME ? undefined : v })}
            />
          )}
        </Row>
      </Section>

      <Section memoryKey={memoryKey} title={t('Identity')}>
        <Row label={t('Icon')} modified={modified('icon')} onReset={() => reset('icon')} help={t('Shown before the title.')}>
          {() => <IconPicker label={t('Icon')} className="w-full" mixed={isMixed(icon)} value={isMixed(icon) ? null : (icon ?? null)} onChange={(v) => write({ icon: v ?? undefined })} />}
        </Row>
        <Row label={t('Accent colour')} modified={modified('accent')} onReset={() => reset('accent')} help={t('Live mark, bars and the main series when its colour is “Theme”.')}>
          {() => colorField('accent', t('Accent colour'), 'role:primary', 'marks')}
        </Row>
      </Section>
    </>
  );
}

function findAppearance(doc: Parameters<typeof ops.updateItem>[0], id: ItemId): Appearance | undefined {
  for (const s of doc.sections) {
    for (const it of s.items) {
      if (it.id === id) return it.appearance;
      if (it.kind === 'group') for (const m of it.members) if (m.id === id) return m.appearance;
    }
  }
  return undefined;
}

/** Number of appearance overrides of an item (for the tab's modified marker). */
export function appearanceCount(item: SectionItem): number {
  return item.appearance ? Object.keys(item.appearance).length : 0;
}
