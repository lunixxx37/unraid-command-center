// Text `gen.text` and Markdown `gen.markdown` (spec §7.10). Both are user text, rendered as text (Markdown through
// the tokenizer → React nodes). Variant "Plain" has no surface; "On panel" draws a panel surface inside the
// widget area (the frame is bare for both, because `bare` cannot depend on the variant).
import type { ReactNode } from 'react';
import { FileText, Type } from 'lucide-react';
import { t } from '@/i18n';
import { LIMITS } from '../../model/types';
import { readEnum } from '../common/settings';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { MarkdownView } from './MarkdownView';

const SURFACE_VARIANTS: Option[] = [
  { value: 'plain', label: 'Plain' },
  { value: 'on-panel', label: 'On panel' },
];

/** Panel surface for the "On panel" variant, else the bare content. */
export function Surface({ onPanel, className = '', children }: { onPanel: boolean; className?: string; children: ReactNode }) {
  return (
    <div
      className={`h-full min-h-0 w-full overflow-hidden ${onPanel ? 'rounded-[var(--cc-radius-lg)] border-[length:var(--cd-border-w,1px)] border-line-1 bg-surface-1 px-[var(--cc-panel-pad,1rem)] py-3 shadow-panel' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- Text

const SIZE_CLASS = { S: 'text-sm', M: 'text-base', L: 'text-xl', XL: 'text-3xl' } as const;
const WEIGHT_CLASS = { regular: 'font-normal', medium: 'font-medium', semibold: 'font-semibold', bold: 'font-bold' } as const;
const ALIGN_CLASS = { left: 'text-left justify-start', center: 'text-center justify-center', right: 'text-right justify-end' } as const;
const VALIGN_CLASS = { top: 'items-start', middle: 'items-center', bottom: 'items-end' } as const;

const TEXT_SETTINGS: SettingDef[] = [
  { key: 'text', tab: 'data', section: 'Content', label: 'Text', control: { kind: 'text', maxLength: LIMITS.textChars, multiline: true }, default: '' },
  {
    key: 'size',
    tab: 'viz',
    section: 'Text',
    label: 'Size',
    control: { kind: 'segmented', options: ['S', 'M', 'L', 'XL'].map((v) => ({ value: v, label: v })) },
    default: 'M',
  },
  {
    key: 'weight',
    tab: 'viz',
    section: 'Text',
    label: 'Weight',
    control: {
      kind: 'segmented',
      options: [
        { value: 'regular', label: 'Regular' },
        { value: 'medium', label: 'Medium' },
        { value: 'semibold', label: 'Semibold' },
        { value: 'bold', label: 'Bold' },
      ],
    },
    default: 'regular',
  },
  {
    key: 'align',
    tab: 'viz',
    section: 'Text',
    label: 'Alignment',
    control: {
      kind: 'segmented',
      options: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Centre' },
        { value: 'right', label: 'Right' },
      ],
    },
    default: 'left',
  },
  {
    key: 'valign',
    tab: 'viz',
    section: 'Text',
    label: 'Vertical alignment',
    control: {
      kind: 'segmented',
      options: [
        { value: 'top', label: 'Top' },
        { value: 'middle', label: 'Middle' },
        { value: 'bottom', label: 'Bottom' },
      ],
    },
    default: 'middle',
  },
];

function TextWidget({ settings, variant, interactive, navigable }: WidgetRenderProps) {
  const text = typeof settings.text === 'string' ? settings.text.slice(0, LIMITS.textChars) : '';
  const size = readEnum(settings.size, ['S', 'M', 'L', 'XL'] as const, 'M');
  const weight = readEnum(settings.weight, ['regular', 'medium', 'semibold', 'bold'] as const, 'regular');
  const align = readEnum(settings.align, ['left', 'center', 'right'] as const, 'left');
  const valign = readEnum(settings.valign, ['top', 'middle', 'bottom'] as const, 'middle');
  // In the editor an empty text shows a muted placeholder so the widget can be found; elsewhere nothing.
  const editing = !interactive && !navigable;
  return (
    <Surface onPanel={variant === 'on-panel'}>
      <div className={`flex h-full min-h-0 w-full ${ALIGN_CLASS[align]} ${VALIGN_CLASS[valign]}`}>
        {text ? (
          <p className={`min-w-0 whitespace-pre-line break-words leading-snug [overflow-wrap:anywhere] ${SIZE_CLASS[size]} ${WEIGHT_CLASS[weight]}`}>{text}</p>
        ) : editing ? (
          <p className={`text-fg-4 ${SIZE_CLASS[size]}`}>{t('Text')}</p>
        ) : null}
      </div>
    </Surface>
  );
}

export const textWidget: WidgetType = {
  type: 'gen.text',
  category: 'general',
  name: 'Text',
  description: 'A line or a short paragraph.',
  icon: Type,
  size: { w: 3, h: 1, minW: 1, minH: 1 },
  mobileH: 1,
  variants: SURFACE_VARIANTS,
  settings: TEXT_SETTINGS,
  sources: [],
  sourceLabel: '',
  bare: true,
  headerDefault: 'hidden',
  keywords: ['text', 'label', 'note', 'paragraph'],
  Component: TextWidget,
};

// ---------------------------------------------------------------- Markdown

const MD_SETTINGS: SettingDef[] = [
  {
    key: 'content',
    tab: 'data',
    section: 'Content',
    label: 'Content',
    help: 'Headings, bold, italic, code, lists, links and rules. HTML and images are shown as typed.',
    control: { kind: 'markdown', maxLength: LIMITS.markdownChars },
    default: '',
  },
];

function MarkdownWidget({ settings, variant, interactive, navigable }: WidgetRenderProps) {
  const src = typeof settings.content === 'string' ? settings.content.slice(0, LIMITS.markdownChars) : '';
  const editing = !interactive && !navigable;
  return (
    <Surface onPanel={variant === 'on-panel'}>
      <div className={`h-full min-h-0 ${interactive ? 'overflow-y-auto overscroll-contain' : 'overflow-hidden'}`}>
        {src.trim() ? <MarkdownView source={src} navigable={navigable} /> : editing ? <p className="text-sm text-fg-4">{t('Write notes in Markdown in the properties panel.')}</p> : null}
      </div>
    </Surface>
  );
}

export const markdownWidget: WidgetType = {
  type: 'gen.markdown',
  category: 'general',
  name: 'Markdown',
  description: 'Formatted notes.',
  icon: FileText,
  size: { w: 4, h: 3, minW: 2, minH: 1 },
  mobileH: 4,
  variants: SURFACE_VARIANTS,
  settings: MD_SETTINGS,
  sources: [],
  sourceLabel: '',
  bare: true,
  headerDefault: 'hidden',
  keywords: ['markdown', 'notes', 'text', 'links', 'documentation'],
  Component: MarkdownWidget,
};
