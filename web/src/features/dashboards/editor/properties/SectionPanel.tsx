// Panels for a section and a group (spec §5.5).
// Section: title, header style, collapsible, collapse by default, background (none / panel / custom colour),
// visibility per device, order, add below and an inline delete confirmation (no modal).
// Group: label, owner bracket on/off and colour, device visibility, the members, enter / ungroup, and the shared
// Appearance of its members.
import { useEffect, useId, useState } from 'react';
import { ArrowDown, ArrowUp, Group as GroupIcon, LogIn, Plus, Rows3, Trash2, Ungroup } from 'lucide-react';
import { Button, ColorField, IconButton } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor, itemName } from '../store';
import { getWidgetType } from '../../widgets/registry';
import { LIMITS, type Design, type Device, type GroupItem, type Section as SectionT } from '../../model/types';
import type { FoundItem } from '../../model/traverse';
import { AppearanceTab } from './AppearanceTab';
import { FrameStrip } from './FrameStrip';
import { DeviceToggles, Note, PanelTabs, SegField, SwitchField, TextField, segFits } from './controls';
import { PanelBody, PanelHeader, Row, Section } from './parts';
import { concreteColor, rolesOf, themeSwatches, useRecentColors } from './shared';

// ---------------------------------------------------------------------------------------------------------------
// Section

export function SectionPanel({ section, index, count, design }: { section: SectionT; index: number; count: number; design: Design }) {
  const dashboardId = useEditor((s) => s.id);
  const device = useEditor((s) => s.device);
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setConfirm(false), [section.id]);
  const st = useEditor.getState;
  const memKey = 'section';
  const widgets = section.items.reduce((n, it) => n + (it.kind === 'group' ? it.members.length : 1), 0);
  const title = section.title?.trim() || t('Untitled section');
  const update = (patch: Partial<SectionT>, coalesce?: string) => st().updateSection(section.id, patch, { coalesceKey: coalesce ? `section:${section.id}:${coalesce}` : undefined });

  const bgMode = section.background === undefined || section.background === 'none' ? 'none' : section.background === 'panel' ? 'panel' : 'custom';
  const hidden = new Set(section.hiddenOn ?? []);
  const visible = { desktop: !hidden.has('desktop'), tablet: !hidden.has('tablet'), mobile: !hidden.has('mobile') } as Record<Device, boolean | null>;
  const styleLabels = [t('Line'), t('Plain'), t('Hidden')];
  const bgLabels = [t('None'), t('Panel'), t('Custom')];
  const visId = useId();

  return (
    <>
      <PanelHeader
        icon={<Rows3 />}
        title={title}
        sub={`${t('Section {i} of {n}', { i: index + 1, n: count })} · ${tn(widgets, '{n} widget', '{n} widgets')}`}
        actions={
          <>
            <IconButton label={t('Move section up')} disabled={index === 0} onClick={() => st().moveSection(section.id, index - 1)}>
              <ArrowUp />
            </IconButton>
            <IconButton label={t('Move section down')} disabled={index >= count - 1} onClick={() => st().moveSection(section.id, index + 1)}>
              <ArrowDown />
            </IconButton>
          </>
        }
      />
      <PanelBody memoryKey={`${memKey}:${section.id}`}>
        <Section memoryKey={memKey} title={t('Header')}>
          <Row label={t('Title')} modified={!!section.title} onReset={() => update({ title: null })}>
            {(lid) => <TextField labelledBy={lid} value={section.title ?? ''} placeholder={t('Untitled section')} maxLength={LIMITS.titleChars} onChange={(v) => update({ title: v ? v : null }, 'title')} />}
          </Row>
          <Row label={t('Header style')} stacked={!segFits(styleLabels)} help={section.headerStyle === 'hidden' ? t('The section starts without a header; its widgets still keep their own grid.') : undefined}>
            {(lid) => (
              <SegField
                labelledBy={lid}
                value={section.headerStyle}
                options={[
                  { value: 'rule', label: styleLabels[0] },
                  { value: 'plain', label: styleLabels[1] },
                  { value: 'hidden', label: styleLabels[2] },
                ]}
                onChange={(v) => update({ headerStyle: v })}
              />
            )}
          </Row>
          <Row label={t('Collapsible')} help={t('Viewers can fold the section away; the state is kept per viewer.')}>
            {(lid) => <SwitchField labelledBy={lid} checked={!!section.collapsible} disabled={section.headerStyle === 'hidden'} onChange={(v) => update(v ? { collapsible: true } : { collapsible: undefined, collapsedByDefault: undefined })} />}
          </Row>
          <Row label={t('Start collapsed')} help={t('Collapse by default for every viewer.')}>
            {(lid) => <SwitchField labelledBy={lid} checked={!!section.collapsedByDefault} disabled={!section.collapsible || section.headerStyle === 'hidden'} onChange={(v) => update({ collapsedByDefault: v ? true : undefined })} />}
          </Row>
        </Section>
        <Section memoryKey={memKey} title={t('Surface')}>
          <Row label={t('Background')} modified={bgMode !== 'none'} onReset={() => update({ background: undefined })} stacked={!segFits(bgLabels)} help={bgMode !== 'none' ? t('The section gets the panel padding and the dashboard radius.') : undefined}>
            {(lid) => (
              <SegField
                labelledBy={lid}
                value={bgMode}
                options={[
                  { value: 'none', label: bgLabels[0] },
                  { value: 'panel', label: bgLabels[1] },
                  { value: 'custom', label: bgLabels[2] },
                ]}
                onChange={(v) => update({ background: v === 'none' ? undefined : v === 'panel' ? 'panel' : design.roles.panel })}
              />
            )}
          </Row>
          {bgMode === 'custom' && (
            <Row label={t('Colour')}>
              {() => (
                <ColorField
                  label={t('Section background')}
                  className="w-full"
                  value={typeof section.background === 'string' ? section.background : null}
                  allowReset={false}
                  onChange={(c) => c && update({ background: c }, 'bg')}
                  swatches={themeSwatches(design, rolesOf('role:panel', 'role:background'))}
                  themeColor={concreteColor('role:panel', design) ?? undefined}
                  recent={recent}
                  onRecent={pushRecent}
                />
              )}
            </Row>
          )}
        </Section>
        <Section memoryKey={memKey} title={t('Visibility')}>
          <div className="flex items-center gap-2">
            <span id={visId} className="flex-1 text-xs text-fg-2">
              {t('Visible on')}
            </span>
            <DeviceToggles
              labelledBy={visId}
              current={device}
              visible={visible}
              onChange={(d, v) => {
                const next = new Set(hidden);
                if (v) next.delete(d);
                else next.add(d);
                update({ hiddenOn: next.size ? (['desktop', 'tablet', 'mobile'] as Device[]).filter((x) => next.has(x)) : undefined });
              }}
            />
          </div>
          {hidden.size === 3 && <Note tone="warn">{t('This section is hidden on every device.')}</Note>}
        </Section>
        <Section memoryKey={memKey} title={t('Section')} collapsible={false}>
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" icon={<Plus className="size-3.5" />} disabled={count >= LIMITS.sectionsPerDashboard} onClick={() => st().addSection(section.id)}>
              {t('Add section below')}
            </Button>
            {!confirm && (
              <Button size="sm" variant="tertiary" icon={<Trash2 className="size-3.5" />} disabled={count <= 1} title={count <= 1 ? t('A dashboard always has one section.') : undefined} onClick={() => (widgets ? setConfirm(true) : st().removeSection(section.id, false))}>
                {t('Delete section …')}
              </Button>
            )}
          </div>
          {confirm && (
            <div role="group" aria-label={t('Delete section')} className="flex flex-col gap-2 rounded-[var(--cc-radius-md)] border border-crit-line bg-crit-bg px-3 py-2.5">
              <span className="text-xs text-fg-1">{tn(widgets, 'Delete section and its {n} widget?', 'Delete section and its {n} widgets?')}</span>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="danger" autoFocus onClick={() => st().removeSection(section.id, false)}>
                  {t('Delete')}
                </Button>
                <Button size="sm" onClick={() => st().removeSection(section.id, true)}>
                  {t('Keep widgets')}
                </Button>
                <Button size="sm" variant="tertiary" onClick={() => setConfirm(false)}>
                  {t('Cancel')}
                </Button>
              </div>
            </div>
          )}
        </Section>
      </PanelBody>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Group

type GroupTab = 'group' | 'appearance';

export function GroupPanel({ found, design }: { found: FoundItem & { item: GroupItem }; design: Design }) {
  const group = found.item;
  const dashboardId = useEditor((s) => s.id);
  const entered = useEditor((s) => s.selection.enteredGroup === group.id);
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const [tab, setTab] = useState<GroupTab>('group');
  const idBase = useId();
  const st = useEditor.getState;
  const name = itemName(group);
  const memKey = 'group';
  const upd = (patch: Partial<Pick<GroupItem, 'label' | 'bracket' | 'bracketColor'>>, coalesce?: string) =>
    st().updateGroup(group.id, patch, { coalesceKey: coalesce ? `group:${group.id}:${coalesce}` : undefined });
  const bracket = group.bracket !== false;
  const sectionTitle = found.section.title?.trim() || t('Untitled section');

  return (
    <>
      <PanelHeader
        icon={<GroupIcon />}
        title={name}
        sub={`${tn(group.members.length, '{n} widget', '{n} widgets')} · ${t('section ‘{section}’', { section: sectionTitle })}`}
        actions={
          <>
            <IconButton label={entered ? t('Leave group') : t('Edit members')} active={entered} onClick={() => st().enterGroup(entered ? null : group.id)}>
              <LogIn />
            </IconButton>
            <IconButton label={t('Ungroup')} onClick={() => st().ungroup(group.id)}>
              <Ungroup />
            </IconButton>
          </>
        }
      />
      <FrameStrip ids={[group.id]} name={name} />
      <div className="flex-none border-b border-line-1 px-4 py-2.5">
        <PanelTabs
          idBase={idBase}
          label={t('Group settings')}
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'group', label: t('Settings') },
            { value: 'appearance', label: t('Appearance') },
          ]}
        />
      </div>
      <PanelBody key={tab} memoryKey={`${memKey}:${tab}`} id={`${idBase}-panel`} labelledBy={`${idBase}-tab-${tab}`}>
        {tab === 'group' ? (
          <>
            <Section memoryKey={memKey} title={t('Owner bracket')}>
              <Row label={t('Label')} modified={!!group.label} onReset={() => upd({ label: undefined })}>
                {(lid) => <TextField labelledBy={lid} value={group.label ?? ''} placeholder={t('Group name')} maxLength={LIMITS.titleChars} onChange={(v) => upd({ label: v ? v : undefined }, 'label')} />}
              </Row>
              <Row label={t('Bracket')} help={bracket ? t('A thin line with the label across the top of the group.') : t('Without the bracket the members use the full height.')}>
                {(lid) => <SwitchField labelledBy={lid} checked={bracket} onChange={(v) => upd({ bracket: v ? undefined : false })} />}
              </Row>
              <Row label={t('Bracket colour')} modified={group.bracketColor !== undefined} onReset={() => upd({ bracketColor: undefined })}>
                {() => (
                  <ColorField
                    label={t('Bracket colour')}
                    className="w-full"
                    disabled={!bracket}
                    value={group.bracketColor ?? null}
                    onChange={(c) => upd({ bracketColor: c ?? undefined }, 'bracketColor')}
                    swatches={themeSwatches(design, rolesOf(group.bracketColor))}
                    themeColor={concreteColor('role:accent', design) ?? undefined}
                    recent={recent}
                    onRecent={pushRecent}
                  />
                )}
              </Row>
            </Section>
            <Section memoryKey={memKey} title={t('Members')}>
              <ul className="-mx-1 flex flex-col" aria-label={t('Members')}>
                {group.members.map((m) => {
                  const def = getWidgetType(m.type);
                  const Icon = def?.icon;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="flex h-[1.875rem] w-full items-center gap-2 rounded-[var(--cc-radius-sm)] px-1 text-left text-xs text-fg-1 hover:bg-surface-2"
                        onClick={() => {
                          st().enterGroup(group.id);
                          st().select([m.id]);
                        }}
                      >
                        <span className="flex size-5 flex-none items-center justify-center rounded-[var(--cc-radius-xs)] bg-bg-2 text-fg-3 [&>svg]:size-3.5" aria-hidden>
                          {Icon ? <Icon /> : null}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{itemName(m)}</span>
                        {def && itemName(m) !== t(def.name) && <span className="truncate text-2xs text-fg-3">{t(def.name)}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="text-2xs text-fg-3">{t('Double click the group or press Enter on the canvas to arrange its members.')}</p>
            </Section>
          </>
        ) : (
          <AppearanceTab items={[group]} design={design} memoryKey={memKey} dashboardId={dashboardId} groupNote />
        )}
      </PanelBody>
    </>
  );
}
