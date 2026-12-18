// Building blocks of the settings forms: row (name + explanation on the left, control on the right), number field with limits.
import { useEffect, useState, type ReactNode } from 'react';
import { getLocale, useLocale, type Locale } from '@/i18n';

export interface AppSettings {
  intervals: { fast: number; sensors: number; conns: number; storage: number; vms: number; services: number; ping: number };
  retention: { logsDays: number; logsMaxRows: number; accessDays: number; metrics1mDays: number; metrics15mDays: number; dnsDays: number; alertsDays: number };
  thresholds: { cpuWarn: number; cpuCrit: number; ramWarn: number; ramCrit: number; diskWarn: number; diskCrit: number };
  pingTargets: { id: string; label: string; host: string }[];
  serviceChecks: { autoDiscover: boolean; extra: { id: string; name: string; url: string }[] };
  sensorNames: Record<string, string>;
  vpnContainers: string[];
  geo: { autoUpdate: boolean };
  logs: { containerLogs: boolean; containerMaxLinesPerSec: number; excludeContainers: string[] };
  dnsInstances: { id: string; label: string }[];
  /** Language for server-generated texts (alerts, notifications); saved directly from Appearance. */
  language?: Locale;
}
export interface SettingsResp { settings: AppSettings; server: { version: string; allowPublic: boolean; port: number; threadOwners: string; tunnelIps: string[] } }
export type Patch = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void;

export function SettingRow({ name, hint, children, error }: { name: ReactNode; hint?: ReactNode; children: ReactNode; error?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-x-6 gap-y-2 border-b border-line-1 py-3 last:border-0 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <div className="text-base text-fg-1">{name}</div>
        {hint && <div className="text-xs text-fg-3">{hint}</div>}
        {error && <div className="text-xs text-crit-fg">{error}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

/** Decimal number for display in an input: comma in German, point otherwise. Input accepts both. */
const show = (n: number) => (getLocale() === 'de' ? String(n).replace('.', ',') : String(n));

/** Number field: shows value/scale, reports value*scale. Red message outside the limits (the server clamps as well). */
export function NumField({ value, onChange, min, max, unit, scale = 1, step, width = '6rem', label }: { value: number; onChange: (v: number) => void; min: number; max: number; unit?: string; scale?: number; step?: number; width?: string; label: string }) {
  const locale = useLocale();
  const [text, setText] = useState(show(value / scale));
  useEffect(() => {
    const cur = Number(text.replace(',', '.'));
    if (cur * scale !== value) setText(show(value / scale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, scale]);
  // Re-format the decimal separator when the language changes.
  useEffect(() => {
    const cur = Number(text.replace(',', '.'));
    if (Number.isFinite(cur) && text.trim() !== '') setText(show(cur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale]);
  const n = Number(text.replace(',', '.'));
  const bad = text.trim() === '' || !Number.isFinite(n) || n * scale < min || n * scale > max;
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <span className="inline-flex items-center gap-1.5">
        <input
          className="cc-input num text-right"
          style={{ width, borderColor: bad ? 'var(--cc-crit-line)' : undefined }}
          inputMode="decimal"
          aria-label={label}
          aria-invalid={bad}
          value={text}
          step={step}
          onChange={(e) => {
            setText(e.target.value);
            const v = Number(e.target.value.replace(',', '.'));
            if (e.target.value.trim() !== '' && Number.isFinite(v)) onChange(Math.round(v * scale));
          }}
        />
        {unit && <span className="w-8 text-xs text-fg-3">{unit}</span>}
      </span>
      {bad && (
        <span className="num text-2xs text-crit-fg">
          {show(min / scale)}–{show(max / scale)} {unit}
        </span>
      )}
    </span>
  );
}

/** Number of changed leaves between two objects. */
export function diffCount(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
  let n = 0;
  for (const k of keys) n += diffCount((a as any)[k], (b as any)[k]);
  return n;
}
