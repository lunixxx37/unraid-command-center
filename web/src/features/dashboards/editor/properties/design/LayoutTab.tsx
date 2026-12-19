// Design › Layout (spec §8.6, §10.2): grid columns per device (re-flow with the width scaling rule, one undo step,
// with a preview note), auto-arrange, width / maximum width / alignment, section spacing, the app sidebar while
// viewing, the default time range, the fold guide, and the presentation settings (scale, clock, clock corner).
import { useState } from 'react';
import { Select, Slider } from '@/components/ui';
import type { Range } from '@/lib/series';
import { t } from '@/i18n';
import { useEditor } from '../../store';
import { rangeLabel } from '../../../data/range';
import { DESKTOP_COLS, MAX_WIDTHS, MOBILE_COLS, RANGES, TABLET_COLS } from '../../../model/defaults';
import { isAutoLayout } from '../../../layout/derive';
import type { DashboardDoc, Design, Device, PresentationSettings } from '../../../model/types';
import { AnchorGrid, Note, SegField, SwitchField, segFits, type AnchorCell } from '../controls';
import { Row, Section } from '../parts';
import { DEVICE_ICON, deviceName } from '../shared';

const COLS: Record<Device, readonly number[]> = { desktop: DESKTOP_COLS, tablet: TABLET_COLS, mobile: MOBILE_COLS };

const CORNERS: AnchorCell<PresentationSettings['clockPos']>[][] = [
  [
    { value: 'top-left', name: 'Top left' },
    { value: 'top-right', name: 'Top right' },
  ],
  [
    { value: 'bottom-left', name: 'Bottom left' },
    { value: 'bottom-right', name: 'Bottom right' },
  ],
];

export function LayoutTab({ doc, memoryKey }: { doc: DashboardDoc; memoryKey: string }) {
  const design = doc.design;
  const st = useEditor.getState;
  const [preview, setPreview] = useState<{ device: Device; to: number } | null>(null);
  const setDesign = <K extends keyof Design>(k: K, v: Design[K], name: string, continuous = false) => st().updateDesign({ [k]: v } as Partial<Design>, { name, coalesceKey: continuous ? `layout:${String(k)}` : undefined });
  const setPresentation = (patch: Partial<PresentationSettings>, name: string) =>
    st().apply(name, (d) => {
      const next = { ...d.presentation, ...patch };
      return (Object.keys(patch) as (keyof PresentationSettings)[]).every((k) => d.presentation[k] === next[k]) ? d : { ...d, presentation: next };
    });

  const widthLabels = [t('Full'), t('Constrained')];
  const alignLabels = [t('Left'), t('Centre')];
  const sidebarLabels = [t('Default'), t('Collapsed'), t('Hidden')];
  const clockLabels = [t('Off'), t('Time'), t('Time and date')];

  return (
    <>
      <Section memoryKey={memoryKey} title={t('Grid')}>
        {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => {
          const Icon = DEVICE_ICON[d];
          const auto = isAutoLayout(doc, d);
          return (
            <Row key={d} label={deviceName(d)} help={preview?.device === d ? t('{from} → {to} columns: widths are scaled, nothing is removed', { from: doc.cols[d], to: preview.to }) : undefined}>
              {(lid) => (
                <span className="flex w-full items-center gap-2">
                  <Icon className="size-3.5 flex-none text-fg-3" aria-hidden />
                  <SegField
                    labelledBy={lid}
                    value={String(doc.cols[d])}
                    options={COLS[d].map((c) => ({ value: String(c), label: String(c) }))}
                    onPreview={(v) => setPreview(v ? { device: d, to: Number(v) } : null)}
                    onChange={(v) => {
                      setPreview(null);
                      st().setColumns(d, Number(v));
                    }}
                  />
                  {d !== 'desktop' && <span className={`flex-none text-2xs ${auto ? 'text-fg-3' : 'text-accent-fg'}`}>{auto ? t('Auto') : t('Custom')}</span>}
                </span>
              )}
            </Row>
          );
        })}
        <p className="text-2xs text-fg-3">{t('Columns per device. Widths and minimum sizes scale with the column count.')}</p>
        <Row label={t('Auto-arrange')} help={doc.autoArrange ? t('Widgets float up and close gaps.') : t('Free placement: empty cells stay empty, nothing overlaps.')}>
          {(lid) => <SwitchField labelledBy={lid} checked={doc.autoArrange} onChange={(v) => st().apply(v ? t('Turn on auto-arrange') : t('Turn off auto-arrange'), (x) => (x.autoArrange === v ? x : { ...x, autoArrange: v }))} />}
        </Row>
      </Section>

      <Section memoryKey={memoryKey} title={t('Page')}>
        <Row label={t('Width')} stacked={!segFits(widthLabels)}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.width}
              options={[
                { value: 'full', label: widthLabels[0] },
                { value: 'constrained', label: widthLabels[1] },
              ]}
              onChange={(v) => setDesign('width', v, t('Change dashboard width'))}
            />
          )}
        </Row>
        {design.width === 'constrained' && (
          <>
            <Row label={t('Maximum width')}>
              {(lid) => (
                <Select
                  labelledBy={lid}
                  label={t('Maximum width')}
                  className="w-full"
                  value={String(design.maxWidth)}
                  options={MAX_WIDTHS.map((w) => ({ value: String(w), label: t('{n} px', { n: w }) }))}
                  onChange={(v) => setDesign('maxWidth', Number(v) as Design['maxWidth'], t('Change maximum width'))}
                />
              )}
            </Row>
            <Row label={t('Alignment')} stacked={!segFits(alignLabels)}>
              {(lid) => (
                <SegField
                  labelledBy={lid}
                  value={design.align}
                  options={[
                    { value: 'left', label: alignLabels[0] },
                    { value: 'center', label: alignLabels[1] },
                  ]}
                  onChange={(v) => setDesign('align', v, t('Change alignment'))}
                />
              )}
            </Row>
          </>
        )}
        <Row label={t('Section spacing')}>
          {(lid) => <Slider labelledBy={lid} label={t('Section spacing')} className="w-full" min={0} max={64} step={4} unit="px" ticks={[20]} value={design.sectionSpacing} onChange={(v) => setDesign('sectionSpacing', v, t('Change section spacing'), true)} />}
        </Row>
      </Section>

      <Section memoryKey={memoryKey} title={t('Viewing')}>
        <Row label={t('App sidebar')} stacked={!segFits(sidebarLabels)} help={t('Applies while this dashboard is viewed. Default keeps the sidebar as each viewer set it.')}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.sidebar}
              options={[
                { value: 'normal', label: sidebarLabels[0] },
                { value: 'collapsed', label: sidebarLabels[1] },
                { value: 'hidden', label: sidebarLabels[2] },
              ]}
              onChange={(v) => setDesign('sidebar', v, t('Change sidebar when viewing'))}
            />
          )}
        </Row>
        <Row label={t('Time range')} help={t('Widgets set to “Dashboard” use this range.')}>
          {(lid) => (
            <Select
              labelledBy={lid}
              label={t('Default time range')}
              className="w-full"
              value={doc.range}
              options={RANGES.map((r) => ({ value: r, label: rangeLabel(r) }))}
              onChange={(r: Range) => st().apply(t('Set time range to {range}', { range: rangeLabel(r) }), (x) => (x.range === r ? x : { ...x, range: r }))}
            />
          )}
        </Row>
        <Row label={t('Fold guide')} help={t('A dashed line on the canvas that shows what fits on one presentation screen.')}>
          {(lid) => (
            <Select
              labelledBy={lid}
              label={t('Fold guide')}
              className="w-full"
              value={design.foldGuide}
              options={[
                { value: 'off', label: t('Off') },
                { value: '16:9', label: '16 : 9' },
                { value: '16:10', label: '16 : 10' },
                { value: '21:9', label: '21 : 9' },
              ]}
              onChange={(v) => setDesign('foldGuide', v, t('Change fold guide'))}
            />
          )}
        </Row>
      </Section>

      <Section memoryKey={memoryKey} title={t('Presentation')}>
        <Row label={t('Scale')} help={doc.presentation.scale === 'fit-screen' ? t('Everything above the fold guide fills the screen without scrolling.') : doc.presentation.scale === 'fit-width' ? t('The width fills the screen; arrow keys scroll.') : undefined}>
          {(lid) => (
            <Select
              labelledBy={lid}
              label={t('Presentation scale')}
              className="w-full"
              value={doc.presentation.scale}
              options={[
                { value: 'fit-screen', label: t('Fit screen') },
                { value: 'fit-width', label: t('Fit width') },
                { value: '100', label: '100 %' },
                { value: '125', label: '125 %' },
                { value: '150', label: '150 %' },
              ]}
              onChange={(v) => setPresentation({ scale: v }, t('Change presentation scale'))}
            />
          )}
        </Row>
        <Row label={t('Clock')} stacked={!segFits(clockLabels)}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={doc.presentation.clock}
              options={[
                { value: 'off', label: clockLabels[0] },
                { value: 'time', label: clockLabels[1] },
                { value: 'datetime', label: clockLabels[2] },
              ]}
              onChange={(v) => setPresentation({ clock: v }, t('Change presentation clock'))}
            />
          )}
        </Row>
        <Row label={t('Clock position')}>
          {() => <AnchorGrid label={t('Clock position')} value={doc.presentation.clockPos} disabled={doc.presentation.clock === 'off'} cells={CORNERS.map((r) => r.map((c) => ({ ...c, name: t(c.name) })))} onChange={(v) => setPresentation({ clockPos: v }, t('Change clock position'))} />}
        </Row>
        {doc.presentation.clock !== 'off' && hasClockWidget(doc) && <Note>{t('This dashboard already contains a Clock widget.')}</Note>}
      </Section>
    </>
  );
}

function hasClockWidget(doc: DashboardDoc): boolean {
  return doc.sections.some((s) => s.items.some((it) => (it.kind === 'widget' ? it.type === 'gen.clock' : it.members.some((m) => m.type === 'gen.clock'))));
}
