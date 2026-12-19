// Font select: a Select whose rows are set in their own face (custom-dashboard spec §5.6.2).
// Only self-hosted (Geist) and system fonts: nothing can be loaded from the web (CSP).
import type { FontId } from '@/features/dashboards/model/types';
import { Select, type SelectOption } from './Select';
import { t } from '@/i18n';

/** CSS font stacks per FontId. 'theme' follows the surrounding font (the dashboard theme decides). */
export const FONT_STACKS: Record<FontId, string> = {
  theme: 'inherit',
  geist: 'var(--cc-font-sans)',
  'geist-mono': 'var(--cc-font-mono)',
  'system-ui': 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  'system-serif': 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  'system-mono': 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
};

export const FONT_IDS: FontId[] = ['theme', 'geist', 'geist-mono', 'system-ui', 'system-serif', 'system-mono'];

/** Translated display name of a font choice. */
export function fontLabel(id: FontId): string {
  switch (id) {
    case 'theme':
      return t('Theme default');
    case 'geist':
      return t('Geist (sans)');
    case 'geist-mono':
      return 'Geist Mono';
    case 'system-ui':
      return t('System UI');
    case 'system-serif':
      return t('System serif');
    case 'system-mono':
      return t('System monospace');
  }
}

export interface FontSelectProps {
  /** null = mixed (multi-selection) */
  value: FontId | null;
  onChange: (value: FontId) => void;
  label: string;
  labelledBy?: string;
  /** CSS font stack the "Theme default" row is previewed in (default: the app sans) */
  themeFont?: string;
  /** limit the offered choices (e.g. without 'theme' in the dashboard design itself) */
  choices?: FontId[];
  size?: 'sm' | 'md';
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}

export function FontSelect({ value, onChange, label, labelledBy, themeFont, choices = FONT_IDS, size, disabled, placeholder, className }: FontSelectProps) {
  const options: SelectOption<FontId>[] = choices.map((id) => ({
    value: id,
    label: fontLabel(id),
    labelStyle: { fontFamily: id === 'theme' ? (themeFont ?? 'var(--cc-font-sans)') : FONT_STACKS[id] },
  }));
  return <Select value={value} options={options} onChange={onChange} label={label} labelledBy={labelledBy} size={size} disabled={disabled} placeholder={placeholder} className={className} />;
}
