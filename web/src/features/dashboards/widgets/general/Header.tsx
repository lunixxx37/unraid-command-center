// Custom Header `gen.header` (spec §7.10): a title band for a dashboard or an area. Variants: Title · Title with
// subtitle · Title with host name and system status (host name, address, system state from the open alerts,
// a running parity check and the uptime, all from the `status` topic). The accent marker and the icon use the
// widget's Appearance accent, else the dashboard highlight (Accent role, §8.2).
import { PanelTop } from 'lucide-react';
import { iconComponent, Pill } from '@/components/ui';
import { useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import type { StatusBar } from '@/shell/types';
import { readBool, readEnum } from '../common/settings';
import type { SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { accentOf, useLiveReport } from './runtime';

const HOST = 'title-with-host-name-and-system-status';

const SETTINGS: SettingDef[] = [
  { key: 'title', tab: 'data', section: 'Content', label: 'Title', help: 'Empty with host name and status: the server name.', control: { kind: 'text', maxLength: 120 }, default: '' },
  { key: 'subtitle', tab: 'data', section: 'Content', label: 'Subtitle', control: { kind: 'text', maxLength: 200 }, default: '', when: (_s, v) => v === 'title-with-subtitle' },
  { key: 'icon', tab: 'viz', section: 'Look', label: 'Icon', control: { kind: 'icon' }, default: '' },
  { key: 'marker', tab: 'viz', section: 'Look', label: 'Accent marker', control: { kind: 'toggle' }, default: true },
  {
    key: 'align',
    tab: 'viz',
    section: 'Look',
    label: 'Alignment',
    control: {
      kind: 'segmented',
      options: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Centre' },
      ],
    },
    default: 'left',
  },
  {
    key: 'size',
    tab: 'viz',
    section: 'Look',
    label: 'Size',
    control: {
      kind: 'segmented',
      options: [
        { value: 'S', label: 'S' },
        { value: 'M', label: 'M' },
        { value: 'L', label: 'L' },
      ],
    },
    default: 'M',
  },
];

const TITLE_CLASS = { S: 'text-lg', M: 'text-2xl', L: 'text-4xl' } as const;
const SUB_CLASS = { S: 'text-xs', M: 'text-sm', L: 'text-base' } as const;

/** System state pill as in the status bar: critical / warnings from the open alerts, else "All normal". */
export function SystemPill({ s, tips }: { s: StatusBar | undefined; tips: boolean }) {
  if (!s) return <Pill tone="off" icon={false}>–</Pill>;
  if (s.alerts.crit) return <Pill tone="crit" tip={tips ? t('Open critical alerts') : undefined}>{t('{n} critical', { n: s.alerts.crit })}</Pill>;
  if (s.alerts.warn) return <Pill tone="warn" tip={tips ? t('Open warnings') : undefined}>{tn(s.alerts.warn, '{n} warning', '{n} warnings')}</Pill>;
  return <Pill tone="ok">{t('All normal')}</Pill>;
}

function HeaderWidget({ item, settings, variant, interactive, navigable, setLive }: WidgetRenderProps) {
  const host = variant === HOST;
  const { data: s, ts } = useTopic<StatusBar>(host ? 'status' : '__none');
  useLiveReport(setLive, host, host ? ts : null, host ? 2000 : undefined);

  const size = readEnum(settings.size, ['S', 'M', 'L'] as const, 'M');
  const center = settings.align === 'center';
  const marker = readBool(settings.marker, true);
  const Icon = iconComponent(typeof settings.icon === 'string' ? settings.icon : null);
  const accent = accentOf(item);
  const own = typeof settings.title === 'string' ? settings.title.trim() : '';
  const title = own || (host ? (s?.name ?? '') : '');
  const subtitle = variant === 'title-with-subtitle' && typeof settings.subtitle === 'string' ? settings.subtitle.trim() : '';
  const editing = !interactive && !navigable;

  return (
    <div className={`@container flex h-full min-h-0 w-full items-center gap-3 overflow-hidden ${center ? 'justify-center text-center' : ''}`}>
      {marker && (
        <span className={`flex-none leading-none ${TITLE_CLASS[size]}`} aria-hidden>
          <span className="block h-[1.15em] w-1 rounded-full" style={{ background: accent }} />
        </span>
      )}
      {Icon && (
        <span className={`flex-none leading-none ${TITLE_CLASS[size]}`} aria-hidden>
          <Icon className="size-[0.9em]" style={{ color: accent }} />
        </span>
      )}
      <div className={`flex min-w-0 ${host ? 'items-baseline gap-3' : 'flex-col justify-center'} ${center ? 'items-center' : ''}`}>
        {title ? (
          <h2 className={`min-w-0 truncate font-semibold leading-tight tracking-tight text-fg-1 ${TITLE_CLASS[size]}`}>{title}</h2>
        ) : editing ? (
          <h2 className={`truncate font-semibold leading-tight text-fg-4 ${TITLE_CLASS[size]}`}>{t('Title')}</h2>
        ) : null}
        {subtitle && <p className={`min-w-0 truncate text-fg-3 ${SUB_CLASS[size]}`}>{subtitle}</p>}
        {host && s?.ip && <span className={`num flex-none text-fg-3 @max-[26rem]:hidden ${SUB_CLASS[size]}`}>{s.ip}</span>}
      </div>
      {host && (
        <div className="flex min-w-0 flex-none items-center gap-2">
          <SystemPill s={s} tips={interactive} />
          {s?.parity && s.parity.progressPct !== null && (
            <span className="@max-[34rem]:hidden">
              <Pill tone="info">{t('Parity check {pct}', { pct: `${f.dec(s.parity.progressPct, 1)}${f.NNBSP}%` })}</Pill>
            </span>
          )}
        </div>
      )}
      {host && s?.uptime ? (
        <span className="num ml-auto flex-none text-right text-xs text-fg-3 @max-[40rem]:hidden">{t('Uptime {time}', { time: f.duration(s.uptime) })}</span>
      ) : null}
    </div>
  );
}

export const headerWidget: WidgetType = {
  type: 'gen.header',
  category: 'general',
  name: 'Custom Header',
  description: 'A title band for a dashboard or an area.',
  icon: PanelTop,
  size: { w: 12, h: 1, minW: 3, minH: 1 },
  mobileH: 1,
  variants: [
    { value: 'title', label: 'Title' },
    { value: 'title-with-subtitle', label: 'Title with subtitle' },
    { value: HOST, label: 'Title with host name and system status' },
  ],
  settings: SETTINGS,
  sources: [],
  sourceLabel: '',
  bare: true,
  headerDefault: 'hidden',
  keywords: ['header', 'title', 'heading', 'banner', 'host'],
  Component: HeaderWidget,
};
