// Divider `gen.divider` and Spacer `gen.spacer` (spec §7.10): layout helpers without data.
// The Spacer is invisible except in the editor canvas, where a dashed line-2 frame labelled "Spacer" shows it.
// Edit mode is recognised by the renderer's root attribute `data-cd-mode="edit"` (the render flags alone cannot
// tell the editor canvas from thumbnails and version previews).
import { SeparatorHorizontal, SquareDashed } from 'lucide-react';
import { t } from '@/i18n';
import { readEnum } from '../common/settings';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { cssColor } from './runtime';

// ---------------------------------------------------------------- Divider

const DIVIDER_SETTINGS: SettingDef[] = [
  {
    key: 'style',
    tab: 'viz',
    section: 'Line',
    label: 'Style',
    control: {
      kind: 'segmented',
      options: [
        { value: 'solid', label: 'Solid' },
        { value: 'dashed', label: 'Dashed' },
      ],
    },
    default: 'solid',
  },
  { key: 'color', tab: 'viz', section: 'Line', label: 'Colour', control: { kind: 'color' }, default: 'role:border' },
  {
    key: 'thickness',
    tab: 'viz',
    section: 'Line',
    label: 'Thickness',
    control: {
      kind: 'segmented',
      options: [
        { value: '1', label: '1 px' },
        { value: '2', label: '2 px' },
      ],
    },
    default: '1',
  },
  { key: 'label', tab: 'data', section: 'Content', label: 'Label', control: { kind: 'text', maxLength: 60 }, default: '', when: (_s, v) => v === 'with-label' },
];

function DividerWidget({ settings, variant }: WidgetRenderProps) {
  const v = readEnum(variant, ['horizontal', 'vertical', 'with-label'] as const, 'horizontal');
  const color = cssColor(settings.color, 'var(--cc-line-1)');
  const width = settings.thickness === '2' ? 2 : 1;
  const style = settings.style === 'dashed' ? 'dashed' : 'solid';
  const label = typeof settings.label === 'string' ? settings.label.trim() : '';
  if (v === 'vertical')
    return (
      <div className="flex h-full w-full justify-center" role="separator" aria-orientation="vertical">
        <span className="h-full" style={{ borderLeft: `${width}px ${style} ${color}` }} />
      </div>
    );
  const line = <span className="min-w-4 flex-1" style={{ borderTop: `${width}px ${style} ${color}` }} />;
  return (
    <div className="flex h-full w-full items-center gap-3" role="separator" aria-orientation="horizontal" aria-label={label || undefined}>
      {v === 'with-label' && label ? (
        <>
          {line}
          <span className="label-micro max-w-[70%] flex-none truncate">{label}</span>
          {line}
        </>
      ) : (
        line
      )}
    </div>
  );
}

export const dividerWidget: WidgetType = {
  type: 'gen.divider',
  category: 'general',
  name: 'Divider',
  description: 'A line between areas.',
  icon: SeparatorHorizontal,
  size: { w: 12, h: 1, minW: 1, minH: 1 },
  mobileH: 1,
  variants: [
    { value: 'horizontal', label: 'Horizontal' },
    { value: 'vertical', label: 'Vertical' },
    { value: 'with-label', label: 'With label' },
  ],
  settings: DIVIDER_SETTINGS,
  sources: [],
  sourceLabel: '',
  bare: true,
  headerDefault: 'hidden',
  keywords: ['divider', 'line', 'separator', 'rule'],
  Component: DividerWidget,
};

// ---------------------------------------------------------------- Spacer

function SpacerWidget(_props: WidgetRenderProps) {
  return (
    <div
      className="cd-spacer hidden h-full w-full items-center justify-center rounded-[var(--cc-radius-md)] border border-dashed border-line-2 text-xs text-fg-3 [[data-cd-mode=edit]_&]:flex"
      aria-hidden
    >
      {t('Spacer')}
    </div>
  );
}

export const spacerWidget: WidgetType = {
  type: 'gen.spacer',
  category: 'general',
  name: 'Spacer',
  description: 'Deliberate empty space.',
  icon: SquareDashed,
  size: { w: 2, h: 1, minW: 1, minH: 1 },
  mobileH: 1,
  variants: [{ value: 'empty', label: 'Empty space' }],
  settings: [],
  sources: [],
  sourceLabel: '',
  bare: true,
  headerDefault: 'hidden',
  keywords: ['spacer', 'gap', 'empty', 'space'],
  Component: SpacerWidget,
};
