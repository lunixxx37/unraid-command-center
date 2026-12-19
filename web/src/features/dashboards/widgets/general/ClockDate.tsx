// Clock `gen.clock` and Date `gen.date` (spec §7.10). Both tick on the app's shared 1 s clock (useNowCoarse), so
// any number of clocks adds no timer. The server time zone comes from the `status` topic (`tz`); when it is not
// known yet (or not valid for Intl), the device time zone is used and the label says so.
import { useMemo } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { useNowCoarse, useTopic } from '@/lib/live';
import { intlLocale, t, useLocale } from '@/i18n';
import type { StatusBar } from '@/shell/types';
import { readBool, readEnum } from '../common/settings';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';

const fmtCache = new Map<string, Intl.DateTimeFormat | null>();
/** Cached formatter; null when the time zone is not valid for this browser. */
function formatter(locale: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat | null {
  const key = `${locale}|${JSON.stringify(o)}`;
  let f = fmtCache.get(key);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat(locale, o);
    } catch {
      f = null;
    }
    fmtCache.set(key, f);
  }
  return f;
}

/** Valid IANA time zone of the server, or undefined (= device time zone). */
export function useServerTimeZone(enabled: boolean): string | undefined {
  const tz = useTopic<StatusBar>(enabled ? 'status' : '__none').data?.tz ?? undefined;
  return tz && formatter('en', { timeZone: tz }) ? tz : undefined;
}

// ---------------------------------------------------------------- Clock

const CLOCK_SETTINGS: SettingDef[] = [
  {
    key: 'hours',
    tab: 'data',
    section: 'Format',
    label: 'Hours',
    control: {
      kind: 'segmented',
      options: [
        { value: '24', label: '24 h' },
        { value: '12', label: '12 h' },
      ],
    },
    default: '24',
  },
  {
    key: 'timezone',
    tab: 'data',
    section: 'Format',
    label: 'Time zone',
    control: {
      kind: 'segmented',
      options: [
        { value: 'server', label: 'Server' },
        { value: 'device', label: 'This device' },
      ],
    },
    default: 'server',
  },
  { key: 'label', tab: 'data', section: 'Content', label: 'Label', help: 'Shown above the time, e.g. a city.', control: { kind: 'text', maxLength: 40 }, default: '' },
];

function ClockWidget({ settings, variant }: WidgetRenderProps) {
  useLocale();
  const now = useNowCoarse();
  const wantServer = settings.timezone !== 'device';
  const serverTz = useServerTimeZone(wantServer);
  const tz = wantServer ? serverTz : undefined;
  const h12 = settings.hours === '12';
  const seconds = variant === 'with-seconds';
  const withDate = variant === 'with-date';
  const locale = intlLocale();
  const time = formatter(locale, { hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined, hour12: h12, timeZone: tz })?.format(now) ?? '';
  const date = withDate ? (formatter(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz })?.format(now) ?? '') : '';
  const label = typeof settings.label === 'string' ? settings.label.trim() : '';
  const note = wantServer && !serverTz ? t('Device time zone') : '';
  // Font size follows the widget box (container query units): width share by character count, height share by lines.
  const lines = 1 + (withDate ? 0.55 : 0) + (label || note ? 0.4 : 0);
  const chars = time.length || 5;
  const size = `clamp(0.875rem, min(${Math.round(70 / lines)}cqh, ${Math.round(150 / chars)}cqw), 14rem)`;
  return (
    <div className="flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden [container-type:size]">
      {(label || note) && <span className="label-micro max-w-full truncate leading-tight">{label || note}</span>}
      <time className="num whitespace-nowrap font-medium leading-none tracking-tight text-fg-1" style={{ fontSize: size }} dateTime={new Date(now).toISOString()} aria-live="off">
        {time}
      </time>
      {withDate && (
        <span className="max-w-full truncate text-fg-2" style={{ fontSize: `clamp(0.75rem, min(${Math.round(22 / lines)}cqh, 6cqw), 3rem)` }}>
          {date}
        </span>
      )}
    </div>
  );
}

export const clockWidget: WidgetType = {
  type: 'gen.clock',
  category: 'general',
  name: 'Clock',
  description: 'The time.',
  icon: Clock,
  size: { w: 3, h: 2, minW: 2, minH: 1 },
  mobileH: 2,
  variants: [
    { value: 'digital', label: 'Digital' },
    { value: 'with-seconds', label: 'With seconds' },
    { value: 'with-date', label: 'With date' },
  ],
  settings: CLOCK_SETTINGS,
  sources: [],
  sourceLabel: '',
  headerDefault: 'hidden',
  keywords: ['clock', 'time', 'timezone'],
  Component: ClockWidget,
};

// ---------------------------------------------------------------- Date

/** ISO 8601 calendar week of a calendar date (year, month 1–12, day). */
export function isoWeek(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
}

const DATE_SETTINGS: SettingDef[] = [{ key: 'week', tab: 'data', section: 'Format', label: 'Show calendar week', control: { kind: 'toggle' }, default: false }];

const DATE_FORMATS = {
  long: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  short: { day: '2-digit', month: '2-digit', year: 'numeric' },
  'weekday-and-date': { weekday: 'short', day: 'numeric', month: 'short' },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

function DateWidget({ settings, variant }: WidgetRenderProps) {
  const lang = useLocale();
  const now = useNowCoarse();
  const v = readEnum(variant, ['long', 'short', 'weekday-and-date'] as const, 'long');
  const week = readBool(settings.week, false);
  const d = new Date(now);
  const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const { text, cw } = useMemo(() => {
    const day = new Date(now);
    return {
      text: formatter(intlLocale(), DATE_FORMATS[v])?.format(day) ?? '',
      cw: isoWeek(day.getFullYear(), day.getMonth() + 1, day.getDate()),
    };
    // recomputed once per day, variant or language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayKey, v, lang]);
  const chars = text.length + (week ? 7 : 0) || 10;
  const size = `clamp(0.875rem, min(60cqh, ${Math.round(160 / chars)}cqw), 6rem)`;
  return (
    <div className="h-full min-h-0 w-full overflow-hidden [container-type:size]">
      <div className="flex h-full items-center gap-[0.5em] whitespace-nowrap" style={{ fontSize: size }}>
      <time className="truncate font-medium leading-none tracking-tight text-fg-1" dateTime={`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`}>
        {text}
      </time>
      {week && <span className="num flex-none text-[0.6em] leading-none text-fg-3">{t('CW {n}', { n: cw })}</span>}
      </div>
    </div>
  );
}

export const dateWidget: WidgetType = {
  type: 'gen.date',
  category: 'general',
  name: 'Date',
  description: 'The date.',
  icon: CalendarDays,
  size: { w: 3, h: 1, minW: 2, minH: 1 },
  mobileH: 1,
  variants: [
    { value: 'long', label: 'Long' },
    { value: 'short', label: 'Short' },
    { value: 'weekday-and-date', label: 'Weekday and date' },
  ],
  settings: DATE_SETTINGS,
  sources: [],
  sourceLabel: '',
  headerDefault: 'hidden',
  keywords: ['date', 'calendar', 'week', 'day'],
  Component: DateWidget,
};
