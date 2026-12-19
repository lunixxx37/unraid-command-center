// Library and properties containers of the editor frame (spec §5.1). Never modal from 640 px up: plain <aside>
// regions with an aria-label, no role="dialog", no focus trap, no scrim, so the canvas and every shortcut stay
// reachable (G3). Docked (≥ 1440 px) they take space in the row; as overlay panels (1024–1439 px) and tablet
// sheets (640–1023 px) they slide over the canvas. Closed, a 28 px edge button reopens them.
//
// Motion (§14): the panel slides with `transform` in dur-3; when a docked panel collapses the canvas takes its
// new width once, after the slide.

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Pin, PinOff } from 'lucide-react';
import { Tip } from '@/components/ui';
import { t } from '@/i18n';
import type { PanelMode } from './panels';

export type PanelSide = 'left' | 'right';

export interface EditorPanelProps {
  side: PanelSide;
  mode: Exclude<PanelMode, 'phone'>;
  open: boolean;
  onToggle: () => void;
  /** accessible name of the region, e.g. "Widget library" */
  label: string;
  /** key hint of the toggle ('L' / 'I') */
  keyHint: string;
  /** overlay mode: both panels may stay open while pinned */
  pinned?: boolean;
  onPinnedChange?: (p: boolean) => void;
  /** data-cd-region value (F6 cycle) */
  region: 'library' | 'properties';
  children: ReactNode;
}

const WIDTH: Record<PanelSide, string> = { left: '18rem', right: '20rem' };

function reducedMotion(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.documentElement.dataset.motion === 'reduced') return true;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Slide state: 'pre' = mounted off-place (next frame slides in), 'in' = shown, 'out' = sliding out, 'gone' = removed. */
type Phase = 'pre' | 'in' | 'out' | 'gone';

function useSlide(open: boolean): Phase {
  const [phase, setPhase] = useState<Phase>(open ? 'pre' : 'gone');
  useEffect(() => {
    if (open) {
      setPhase((p) => (p === 'in' ? p : 'pre'));
      // two frames: the off-place state must be painted once for the transition to run
      let f2 = 0;
      const f1 = requestAnimationFrame(() => {
        f2 = requestAnimationFrame(() => setPhase('in'));
      });
      return () => {
        cancelAnimationFrame(f1);
        cancelAnimationFrame(f2);
      };
    }
    setPhase((p) => (p === 'gone' ? p : 'out'));
    const h = setTimeout(() => setPhase('gone'), reducedMotion() ? 0 : 240);
    return () => clearTimeout(h);
  }, [open]);
  return phase;
}

export function EditorPanel({ side, mode, open, onToggle, label, keyHint, pinned, onPinnedChange, region, children }: EditorPanelProps) {
  const phase = useSlide(open);
  const sheetBottom = mode === 'sheet' && side === 'left';
  const floating = mode !== 'docked';

  if (phase === 'gone') return <EdgeButton side={side} bottom={sheetBottom} label={label} keyHint={keyHint} onClick={onToggle} open={false} />;

  const hiddenTransform = sheetBottom ? 'translateY(100%)' : side === 'left' ? 'translateX(-100%)' : 'translateX(100%)';
  // docked panels enter with 8 px and opacity (§14 "Enter the editor"); floating ones slide in fully
  const enterTransform = floating ? hiddenTransform : side === 'left' ? 'translateX(-0.5rem)' : 'translateX(0.5rem)';
  const style: React.CSSProperties = {
    transform: phase === 'out' ? hiddenTransform : phase === 'pre' ? enterTransform : 'none',
    opacity: phase === 'in' ? 1 : 0,
    transition: phase === 'pre' ? 'none' : 'transform var(--cc-dur-3) var(--cc-ease-out), opacity var(--cc-dur-3) var(--cc-ease-out)',
  };
  let cls = 'flex min-h-0 flex-col bg-surface-1';
  if (mode === 'docked') {
    cls += ` relative flex-none ${side === 'left' ? 'border-r' : 'border-l'} border-line-1`;
    style.width = WIDTH[side];
  } else if (sheetBottom) {
    cls += ' absolute inset-x-0 bottom-0 z-drawer rounded-t-[var(--cc-radius-xl)] border-t border-line-2 shadow-dialog';
    style.height = '48%';
  } else {
    cls += ` absolute inset-y-0 z-drawer shadow-dialog ${side === 'left' ? 'left-0 border-r' : 'right-0 border-l'} border-line-2`;
    style.width = WIDTH[side];
    style.maxWidth = 'calc(100% - 3rem)';
  }

  return (
    <aside className={cls} style={style} aria-label={label} data-cd-region={region} data-cd-panel={mode}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden" style={{ borderRadius: 'inherit' }}>
        {children}
      </div>
      {floating && <EdgeButton side={side} bottom={sheetBottom} label={label} keyHint={keyHint} onClick={onToggle} open pinned={mode === 'overlay' ? pinned : undefined} onPinnedChange={mode === 'overlay' ? onPinnedChange : undefined} attached />}
    </aside>
  );
}

/**
 * 28 px edge button. Closed: sits on the canvas edge and reopens the panel. Open (overlay / sheet): a tab
 * attached to the panel's outer edge that closes it, plus the pin in overlay mode.
 */
function EdgeButton({
  side,
  bottom,
  label,
  keyHint,
  onClick,
  open,
  attached,
  pinned,
  onPinnedChange,
}: {
  side: PanelSide;
  bottom: boolean;
  label: string;
  keyHint: string;
  onClick: () => void;
  open: boolean;
  attached?: boolean;
  pinned?: boolean;
  onPinnedChange?: (p: boolean) => void;
}) {
  const action = open ? t('Hide {panel}', { panel: label }) : t('Show {panel}', { panel: label });
  const Icon = bottom ? (open ? ChevronDown : ChevronUp) : side === 'left' ? (open ? ChevronLeft : ChevronRight) : open ? ChevronRight : ChevronLeft;
  const pos: React.CSSProperties = bottom
    ? attached
      ? { left: '50%', bottom: '100%', transform: 'translateX(-50%)', borderRadius: 'var(--cc-radius-md) var(--cc-radius-md) 0 0', width: '3.5rem', height: '1.375rem' }
      : { left: '50%', bottom: 0, transform: 'translateX(-50%)', borderRadius: 'var(--cc-radius-md) var(--cc-radius-md) 0 0', width: '3.5rem', height: '1.75rem' }
    : attached
      ? { top: '0.75rem', [side === 'left' ? 'left' : 'right']: '100%', borderRadius: side === 'left' ? '0 var(--cc-radius-md) var(--cc-radius-md) 0' : 'var(--cc-radius-md) 0 0 var(--cc-radius-md)', width: '1.375rem' }
      : { top: '0.75rem', [side]: 0, borderRadius: side === 'left' ? '0 var(--cc-radius-md) var(--cc-radius-md) 0' : 'var(--cc-radius-md) 0 0 var(--cc-radius-md)', width: '1.75rem' };
  const btnCls =
    'flex items-center justify-center border border-line-2 bg-surface-1 text-fg-3 transition-colors dur-1 hover:bg-surface-2 hover:text-fg-1 focus-visible:text-fg-1';
  return (
    <div className={`absolute z-drawer flex ${bottom ? 'flex-row' : 'flex-col'} gap-px`} style={pos} data-cd-edge={side}>
      <Tip content={`${action} · ${keyHint}`} placement={bottom ? 'top' : 'right'}>
        <button type="button" className={`${btnCls} ${bottom ? 'h-full flex-1' : 'h-10 w-full'}`} style={{ borderRadius: 'inherit' }} aria-label={action} aria-keyshortcuts={keyHint} aria-expanded={open} onClick={onClick}>
          <Icon className="size-3.5" aria-hidden />
        </button>
      </Tip>
      {onPinnedChange && (
        <Tip content={pinned ? t('Unpin: only the last used panel stays open') : t('Pin: keep both panels open')} placement="right">
          <button type="button" className={`${btnCls} h-8 w-full rounded-[var(--cc-radius-sm)] ${pinned ? 'text-accent-fg' : ''}`} aria-label={t('Keep both panels open')} aria-pressed={!!pinned} onClick={() => onPinnedChange(!pinned)}>
            {pinned ? <PinOff className="size-3.5" aria-hidden /> : <Pin className="size-3.5" aria-hidden />}
          </button>
        </Tip>
      )}
    </div>
  );
}
