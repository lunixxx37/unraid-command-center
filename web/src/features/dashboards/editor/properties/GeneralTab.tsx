// Tab "General" (spec §5.6.3): title (unset / text / empty), description, header mode, link target and the
// position lock. Visibility and position live in the frame strip above the tabs. Multi-selection: header mode
// and lock only (titles and descriptions are per widget).
import { useMemo } from 'react';
import { Select, type SelectOption } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import * as ops from '../ops';
import { useDashboardSummary } from '../../summary';
import { LIMITS, type HeaderMode, type LinkTarget, type WidgetItem } from '../../model/types';
import type { WidgetType } from '../../widgets/types';
import { SegField, SwitchField, TextField, segFits } from './controls';
import { Row, Section } from './parts';
import { isBareItem, isMixed, shared } from './shared';

interface Target {
  id: string;
  item: WidgetItem;
  def: WidgetType;
}

const linkValue = (l: LinkTarget | undefined): string => (l && typeof l === 'object' ? `d:${l.dashboard}` : (l ?? 'default'));
const linkFrom = (v: string): LinkTarget | undefined => (v === 'default' ? undefined : v === 'none' ? 'none' : { dashboard: v.slice(2) });

export function GeneralTab({ targets, memoryKey }: { targets: Target[]; memoryKey: string }) {
  const dashId = useEditor((s) => s.id);
  const summary = useDashboardSummary();
  const one = targets.length === 1 ? targets[0] : null;
  const ids = targets.map((x) => x.id);

  const patchAll = (patch: Partial<WidgetItem>, name: string, coalesceKey?: string) => {
    const st = useEditor.getState();
    if (one) st.updateWidget(one.id, patch, { name, coalesceKey });
    else st.apply(name, (doc) => ids.reduce((d, id) => ops.updateItem(d, id, patch as Record<string, unknown>), doc), { coalesceKey });
  };

  // header mode: default comes from the type (KPI-like and General widgets start hidden or compact)
  const headerOf = (x: Target): HeaderMode => x.item.header ?? x.def.headerDefault ?? 'shown';
  const header = shared(targets.map(headerOf));
  const headerModified = targets.some((x) => x.item.header !== undefined && x.item.header !== (x.def.headerDefault ?? 'shown'));
  const setHeader = (h: HeaderMode) => {
    const st = useEditor.getState();
    const name = one ? t('Change header of ‘{name}’', { name: displayName(one) }) : tn(targets.length, 'Change header of {n} widget', 'Change header of {n} widgets');
    st.apply(name, (doc) => targets.reduce((d, x) => ops.updateItem(d, x.id, { header: h === (x.def.headerDefault ?? 'shown') ? undefined : h }), doc));
  };

  const locked = shared(targets.map((x) => !!x.item.locked));
  const headerLabels = [t('Shown'), t('Compact'), t('Hidden')];

  const linkOptions = useMemo<SelectOption[]>(() => {
    if (!one) return [];
    const others = (summary.items ?? []).filter((d) => d.id !== dashId).sort((a, b) => a.name.localeCompare(b.name));
    const opts: SelectOption[] = [
      { value: 'default', label: t('Default area'), hint: one.def.defaultLink ?? undefined },
      { value: 'none', label: t('None') },
      ...others.map((d) => ({ value: `d:${d.id}`, label: d.name, hint: d.isDefault ? t('Default') : undefined })),
    ];
    const cur = linkValue(one.item.link);
    if (cur.startsWith('d:') && !opts.some((o) => o.value === cur)) opts.push({ value: cur, label: t('Deleted dashboard · missing'), tone: 'warn' });
    return opts;
  }, [one, summary.items, dashId]);

  return (
    <>
      {one && (
        <Section memoryKey={memoryKey} title={t('Text')}>
          <Row
            label={t('Title')}
            modified={one.item.title !== null && one.item.title !== undefined}
            onReset={() => patchAll({ title: null }, t('Reset title of ‘{name}’', { name: displayName(one) }))}
            help={one.item.title === '' ? t('No title is shown. Reset to use the widget name.') : undefined}
          >
            {(lid) => (
              <TextField
                labelledBy={lid}
                value={one.item.title ?? ''}
                placeholder={one.item.title === '' ? t('No title') : t(one.def.name)}
                maxLength={LIMITS.titleChars}
                onChange={(v) => patchAll({ title: v }, t('Rename ‘{name}’', { name: displayName(one) }), `title:${one.id}`)}
              />
            )}
          </Row>
          <Row
            label={t('Description')}
            modified={!!one.item.description}
            onReset={() => patchAll({ description: undefined }, t('Change ‘{name}’', { name: displayName(one) }))}
            help={t('Shown under the title; a tooltip when the header is hidden.')}
            stacked
          >
            {(lid) => (
              <TextField
                labelledBy={lid}
                value={one.item.description ?? ''}
                placeholder={t(one.def.description)}
                maxLength={LIMITS.descriptionChars}
                multiline
                rows={2}
                onChange={(v) => patchAll({ description: v ? v : undefined }, t('Change ‘{name}’', { name: displayName(one) }), `desc:${one.id}`)}
              />
            )}
          </Row>
        </Section>
      )}
      <Section memoryKey={memoryKey} title={t('Header')}>
        {targets.every((x) => isBareItem(x.def, x.item)) ? (
          <p className="text-2xs text-fg-3">{t('This variant is drawn without a panel, so it has no header.')}</p>
        ) : (
          <Row label={t('Header')} modified={headerModified} onReset={() => setHeader(targets[0].def.headerDefault ?? 'shown')} stacked={!segFits(headerLabels)} help={header === 'compact' ? t('A 32 px header.') : header === 'hidden' ? t('The live mark moves into the content corner.') : undefined}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={isMixed(header) ? null : header}
              options={[
                { value: 'shown', label: headerLabels[0] },
                { value: 'compact', label: headerLabels[1] },
                { value: 'hidden', label: headerLabels[2] },
              ]}
              onChange={setHeader}
            />
          )}
        </Row>
        )}
        {one && (
          <Row
            label={t('Link target')}
            modified={one.item.link !== undefined && one.item.link !== 'default'}
            onReset={() => patchAll({ link: undefined }, t('Change link of ‘{name}’', { name: displayName(one) }))}
            help={t('What the header arrow opens in view mode.')}
          >
            {(lid) => (
              <Select
                labelledBy={lid}
                label={t('Link target')}
                className="w-full"
                value={linkValue(one.item.link)}
                options={linkOptions}
                onChange={(v) => patchAll({ link: linkFrom(v) }, t('Change link of ‘{name}’', { name: displayName(one) }))}
              />
            )}
          </Row>
        )}
      </Section>
      <Section memoryKey={memoryKey} title={t('Behaviour')}>
        <Row label={t('Lock position')} modified={!isMixed(locked) && locked} help={t('A locked widget cannot be moved or resized on the canvas.')}>
          {(lid) => (
            <SwitchField
              labelledBy={lid}
              checked={isMixed(locked) ? null : locked}
              onChange={(v) =>
                patchAll(
                  { locked: v ? true : undefined },
                  one ? (v ? t('Lock ‘{name}’', { name: displayName(one) }) : t('Unlock ‘{name}’', { name: displayName(one) })) : v ? tn(targets.length, 'Lock {n} widget', 'Lock {n} widgets') : tn(targets.length, 'Unlock {n} widget', 'Unlock {n} widgets'),
                )
              }
            />
          )}
        </Row>
      </Section>
    </>
  );
}

function displayName(x: Target): string {
  return typeof x.item.title === 'string' && x.item.title.trim() ? x.item.title : t(x.def.name);
}
