// Properties panel layout (custom-dashboard spec §5.6.1): PropSection (micro-label heading, collapsible,
// padding 12/16/14 px, separated by line-1) and PropRow (104 px label column, control right-aligned, row gap
// 10 px, 5 px accent "modified" dot before the label that resets the setting on click).
import { useId, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { Tip } from './Tooltip';
import { t } from '@/i18n';

export interface PropSectionProps {
  /** translated heading (rendered as a micro label) */
  title: string;
  children: ReactNode;
  /** allow collapsing (default true) */
  collapsible?: boolean;
  /** controlled collapsed state; omit for uncontrolled */
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** small controls at the right of the heading (e.g. a reset button) */
  actions?: ReactNode;
  className?: string;
}

export function PropSection({ title, children, collapsible = true, collapsed, defaultCollapsed = false, onCollapsedChange, actions, className = '' }: PropSectionProps) {
  const [own, setOwn] = useState(defaultCollapsed);
  const isCollapsed = collapsible && (collapsed ?? own);
  const bodyId = useId();
  const toggle = () => {
    const next = !isCollapsed;
    if (collapsed === undefined) setOwn(next);
    onCollapsedChange?.(next);
  };
  return (
    <section className={`border-b border-line-1 px-4 pt-3 ${isCollapsed ? 'pb-3' : 'pb-3.5'} ${className}`} aria-label={title}>
      <div className="flex min-h-5 items-center gap-2">
        {collapsible ? (
          <button type="button" className="label-micro -mx-1 flex min-w-0 flex-1 items-center gap-1 rounded-[var(--cc-radius-xs)] px-1 text-left hover:text-fg-2" aria-expanded={!isCollapsed} aria-controls={bodyId} onClick={toggle}>
            <span className="truncate">{title}</span>
            <ChevronDown className="size-3 flex-none transition-transform dur-2" style={{ transform: isCollapsed ? 'rotate(-90deg)' : undefined }} aria-hidden />
          </button>
        ) : (
          <h3 className="label-micro min-w-0 flex-1 truncate">{title}</h3>
        )}
        {actions && <div className="flex flex-none items-center gap-1">{actions}</div>}
      </div>
      {!isCollapsed && (
        <div id={bodyId} className="mt-2.5 flex flex-col gap-2.5">
          {children}
        </div>
      )}
    </section>
  );
}

export interface PropRowProps {
  /** translated label */
  label: string;
  /** id of the control the label belongs to (renders a <label for>) */
  htmlFor?: string;
  /** id given to the label element, for controls that use aria-labelledby */
  labelId?: string;
  /** the setting differs from the widget default or the theme */
  modified?: boolean;
  /** reset this one setting (click on the modified dot) */
  onReset?: () => void;
  /** one sentence under the control */
  help?: ReactNode;
  /** control spans the full width under the label (spacing control, text areas) */
  stacked?: boolean;
  children: ReactNode;
  className?: string;
}

export function PropRow({ label, htmlFor, labelId, modified, onReset, help, stacked, children, className = '' }: PropRowProps) {
  const autoId = useId();
  const lid = labelId ?? `${autoId}-label`;
  const LabelTag = htmlFor ? 'label' : 'span';
  return (
    <div className={`relative flex flex-col gap-1 ${className}`}>
      {modified && <ModifiedDot onReset={onReset} label={label} />}
      <div className={stacked ? 'flex flex-col gap-1.5' : 'flex min-h-[1.625rem] items-center gap-2'}>
        <LabelTag id={lid} htmlFor={htmlFor} className="w-[6.5rem] flex-none truncate text-xs text-fg-2" title={label}>
          {label}
          {modified && <span className="sr-only">{` (${t('modified')})`}</span>}
        </LabelTag>
        <div className={stacked ? 'min-w-0' : 'flex min-w-0 flex-1 items-center justify-end'}>{children}</div>
      </div>
      {help && <div className={`text-2xs text-fg-3 ${stacked ? '' : 'pl-[7rem]'}`}>{help}</div>}
    </div>
  );
}

/** 5 px accent dot in the section's left padding; with onReset it is a button "Reset to default". */
function ModifiedDot({ onReset, label }: { onReset?: () => void; label: string }) {
  const dot = <span className="block size-[0.3125rem] rounded-full bg-accent" aria-hidden />;
  // the hit area is larger than the dot (24 px) but sits in the 16 px section padding left of the label
  const pos = 'absolute -left-4 top-0 flex h-[1.625rem] w-4 items-center justify-center';
  if (!onReset) return <span className={pos}>{dot}</span>;
  return (
    <Tip content={t('Reset to default')}>
      <button type="button" className={`${pos} rounded-[var(--cc-radius-xs)] hover:bg-surface-2`} aria-label={t('Reset {name} to default', { name: label })} onClick={onReset}>
        {dot}
      </button>
    </Tip>
  );
}
