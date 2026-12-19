// Toolbar buttons of the editor (spec §5.2): 28 px icon buttons and small text buttons with a tooltip that names
// the action and its key. A disabled button stays focusable (aria-disabled) so its tooltip can give the reason
// ("Nothing to undo"); it renders at 45 % like the app's disabled controls.

import { forwardRef, type ReactNode } from 'react';
import { Tip } from '@/components/ui';

export interface ToolbarIconButtonProps {
  /** accessible name and first tooltip line */
  label: string;
  /** tooltip text; defaults to the label (use it for "Undo: move ‘CPU’" or a disabled reason) */
  tip?: ReactNode;
  /** key hint shown in the tooltip, e.g. "Ctrl Z" */
  keys?: string;
  /** aria-keyshortcuts value, e.g. "Control+Z" */
  shortcut?: string;
  disabled?: boolean;
  active?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  haspopup?: 'menu' | 'dialog' | 'listbox';
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  className?: string;
}

/** Tooltip content with an optional key hint. */
export function TipText({ text, keys }: { text: ReactNode; keys?: string }) {
  if (!keys) return <>{text}</>;
  return (
    <span className="inline-flex items-center gap-2">
      <span>{text}</span>
      <span className="num text-2xs text-fg-3">{keys}</span>
    </span>
  );
}

export const ToolbarIconButton = forwardRef<HTMLButtonElement, ToolbarIconButtonProps>(function ToolbarIconButton(
  { label, tip, keys, shortcut, disabled, active, pressed, expanded, haspopup, onClick, children, className = '' },
  ref,
) {
  return (
    <Tip content={<TipText text={tip ?? label} keys={keys} />} placement="bottom">
      <button
        ref={ref}
        type="button"
        className={`cc-iconbtn ${disabled ? 'cursor-default opacity-45 hover:!bg-transparent hover:!text-fg-3' : ''} ${className}`}
        aria-label={label}
        aria-disabled={disabled || undefined}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-haspopup={haspopup}
        aria-keyshortcuts={shortcut}
        data-active={active || pressed ? '1' : undefined}
        onClick={(e) => {
          if (disabled) return;
          onClick?.(e);
        }}
      >
        {children}
      </button>
    </Tip>
  );
});

export interface ToolbarTextButtonProps {
  label: string;
  /** icon shown before the label (and alone when `iconOnly`) */
  icon?: ReactNode;
  /** collapse to an icon button (1024–1439 px, §5.1) */
  iconOnly?: boolean;
  variant?: 'primary' | 'secondary' | 'tertiary';
  tip?: ReactNode;
  keys?: string;
  shortcut?: string;
  disabled?: boolean;
  haspopup?: 'menu' | 'dialog' | 'listbox';
  expanded?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  children?: ReactNode;
}

/** Small (26 px) text button in the app's button styles; disabled keeps focus and tooltip. */
export const ToolbarTextButton = forwardRef<HTMLButtonElement, ToolbarTextButtonProps>(function ToolbarTextButton(
  { label, icon, iconOnly, variant = 'secondary', tip, keys, shortcut, disabled, haspopup, expanded, onClick, className = '', children },
  ref,
) {
  const btn = (
    <button
      ref={ref}
      type="button"
      className={`cc-btn ${disabled ? 'cursor-default opacity-45' : ''} ${iconOnly ? (className.includes('!w-') ? '!px-0' : '!w-[1.625rem] !px-0') : ''} ${className}`}
      data-size="sm"
      data-variant={variant === 'secondary' ? undefined : variant}
      aria-label={iconOnly ? label : undefined}
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={shortcut}
      aria-haspopup={haspopup}
      aria-expanded={expanded}
      onClick={(e) => {
        if (disabled) return;
        onClick?.(e);
      }}
    >
      {icon}
      {!iconOnly && (children ?? label)}
    </button>
  );
  const content = tip ?? (iconOnly || keys ? label : null);
  return content ? (
    <Tip content={<TipText text={content} keys={keys} />} placement="bottom">
      {btn}
    </Tip>
  ) : (
    btn
  );
});

/** 1 × 20 px separator between toolbar groups. */
export function ToolbarSep() {
  return <span className="h-5 w-px flex-none bg-line-2" aria-hidden />;
}
