// Spacing control (custom-dashboard spec §5.6.2): four steppers in a cross (top, left · link · right, bottom)
// with a link toggle in the centre. Linked: one value for all sides.
import { useState } from 'react';
import { ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine, Link2, Link2Off } from 'lucide-react';
import { Stepper } from './Stepper';
import { t } from '@/i18n';

export interface Spacing {
  t: number;
  r: number;
  b: number;
  l: number;
}

export interface SpacingControlProps {
  value: Spacing;
  onChange: (value: Spacing) => void;
  onCommit?: (value: Spacing) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** controlled link state; omit to start linked when all four sides are equal */
  linked?: boolean;
  onLinkedChange?: (linked: boolean) => void;
  /** accessible name of the group */
  label: string;
  disabled?: boolean;
}

type Side = keyof Spacing;

export function SpacingControl({ value, onChange, onCommit, min = 0, max = 32, step = 1, unit, linked, onLinkedChange, label, disabled }: SpacingControlProps) {
  const [ownLinked, setOwnLinked] = useState(() => value.t === value.r && value.r === value.b && value.b === value.l);
  const isLinked = linked ?? ownLinked;

  const next = (side: Side, v: number): Spacing => (isLinked ? { t: v, r: v, b: v, l: v } : { ...value, [side]: v });
  const sides: { side: Side; name: string; icon: typeof ArrowUpToLine; area: string }[] = [
    { side: 't', name: t('Top'), icon: ArrowUpToLine, area: '1 / 2' },
    { side: 'l', name: t('Left'), icon: ArrowLeftToLine, area: '2 / 1' },
    { side: 'r', name: t('Right'), icon: ArrowRightToLine, area: '2 / 3' },
    { side: 'b', name: t('Bottom'), icon: ArrowDownToLine, area: '3 / 2' },
  ];

  return (
    <div role="group" aria-label={label} className="grid w-fit grid-cols-[auto_auto_auto] items-center justify-items-center gap-1.5">
      {sides.map(({ side, name, icon: Icon, area }) => (
        <div key={side} style={{ gridArea: area }}>
          <Stepper
            value={value[side]}
            min={min}
            max={max}
            step={step}
            unit={unit}
            letter={<Icon aria-hidden />}
            label={name}
            disabled={disabled}
            width="4.5rem"
            onChange={(v) => onChange(next(side, v))}
            onCommit={onCommit ? (v) => onCommit(next(side, v)) : undefined}
          />
        </div>
      ))}
      <button
        type="button"
        style={{ gridArea: '2 / 2' }}
        className={`flex size-[1.625rem] items-center justify-center rounded-[var(--cc-radius-sm)] border ${isLinked ? 'border-line-accent bg-accent-bg text-accent-fg' : 'border-line-2 text-fg-3 hover:text-fg-1'}`}
        aria-pressed={isLinked}
        aria-label={t('Same value for all sides')}
        title={t('Same value for all sides')}
        disabled={disabled}
        onClick={() => {
          const v = !isLinked;
          if (linked === undefined) setOwnLinked(v);
          onLinkedChange?.(v);
          // linking takes the top value for every side
          if (v && !(value.t === value.r && value.r === value.b && value.b === value.l)) {
            const all = { t: value.t, r: value.t, b: value.t, l: value.t };
            onChange(all);
            onCommit?.(all);
          }
        }}
      >
        {isLinked ? <Link2 className="size-3.5" aria-hidden /> : <Link2Off className="size-3.5" aria-hidden />}
      </button>
    </div>
  );
}
