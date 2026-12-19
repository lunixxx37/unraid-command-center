// Threshold pair (custom-dashboard spec §5.6.2): two steppers "Warning" / "Critical" with a 6 px preview bar
// showing both ticks; "Use alert rule" returns to the app's rule values.
import { Stepper } from './Stepper';
import { t } from '@/i18n';

export interface Thresholds {
  warn: number;
  crit: number;
}

export interface ThresholdPairProps {
  /** null = follow the alert rule (`rule` is shown) */
  value: Thresholds | null;
  onChange: (value: Thresholds | null) => void;
  /** the app's alert-rule values; enables "Use alert rule" */
  rule?: Thresholds;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  /** accessible name of the group */
  label: string;
}

export function ThresholdPair({ value, onChange, rule, min = 0, max = 100, step = 1, unit, disabled, label }: ThresholdPairProps) {
  const shown: Thresholds = value ?? rule ?? { warn: min + (max - min) * 0.8, crit: min + (max - min) * 0.9 };
  const pos = (v: number) => (max > min ? `${Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%` : '0%');
  const following = value === null && !!rule;

  return (
    <div role="group" aria-label={label} className="flex w-full flex-col gap-2">
      <div className="flex items-center justify-end gap-3">
        <label className="flex items-center gap-1.5 text-2xs text-fg-3">
          {t('Warning')}
          <Stepper value={shown.warn} min={min} max={max} step={step} unit={unit} label={t('Warning')} disabled={disabled} width="5rem" onChange={(warn) => onChange({ ...shown, warn })} />
        </label>
        <label className="flex items-center gap-1.5 text-2xs text-fg-3">
          {t('Critical')}
          <Stepper value={shown.crit} min={min} max={max} step={step} unit={unit} label={t('Critical')} disabled={disabled} width="5rem" onChange={(crit) => onChange({ ...shown, crit })} />
        </label>
      </div>
      {/* preview: track with both ticks (status colours are the meaning of a threshold, so they are allowed here) */}
      <div className="relative h-1.5 w-full rounded-full bg-bg-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-1)' }} aria-hidden>
        <span className="absolute -top-0.5 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-warn" style={{ left: pos(shown.warn) }} />
        <span className="absolute -top-0.5 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-crit" style={{ left: pos(shown.crit) }} />
      </div>
      {rule && (
        <div className="flex items-center justify-end gap-2 text-2xs text-fg-3">
          {following && <span>{t('Follows the alert rule')}</span>}
          {!following && (
            <button type="button" className="rounded-[var(--cc-radius-xs)] px-1 text-accent-fg hover:underline disabled:opacity-45" disabled={disabled} onClick={() => onChange(null)}>
              {t('Use alert rule')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
