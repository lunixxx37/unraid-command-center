// Container Status `dkr.status` (spec §7.8): health of chosen containers. "Problems only" with nothing to show:
// green tick and "All containers healthy". Read-only.
import { useMemo } from 'react';
import { HeartPulse } from 'lucide-react';
import { Pill, StatusMatrix } from '@/components/ui';
import { useNowCoarse } from '@/lib/live';
import * as f from '@/lib/format';
import { t } from '@/i18n';
import type { Container } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import { EmptyOk, EmptyNone, FitRows, intervalSetting, NotFoundBlock, readBool, StatusLead, SubLine, useReportStatus, WidgetSkeleton, worstStatus } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, useGo, useHeaderExtra, useReportLive } from '../geo/shared';
import { containerSettings, DOCKER_MS, isProblem, matrixTone, readPick, stateOf, uptimeOf, type DockerPayload } from './shared';

const VARIANTS: Option[] = [
  { value: 'status-matrix', label: 'Status matrix' },
  { value: 'problems-only', label: 'Problems only' },
  { value: 'single-container-tile', label: 'Single container tile' },
];

const SETTINGS: SettingDef[] = [
  ...containerSettings({ autoLabel: 'All' }),
  { key: 'showHealth', tab: 'data', section: 'Source', label: 'Show health check', control: { kind: 'toggle' }, default: true },
  { key: 'showUptime', tab: 'data', section: 'Source', label: 'Show uptime', control: { kind: 'toggle' }, default: false },
  intervalSetting(DOCKER_MS),
];

const healthWord = (h: string | null) => (h === 'healthy' ? t('healthy') : h === 'unhealthy' ? t('unhealthy') : h === 'starting' ? t('starting') : null);

function StatusWidget(p: WidgetRenderProps) {
  const { settings, interactive, navigable, variant, size } = p;
  const showHealth = readBool(settings.showHealth, true);
  const showUptime = readBool(settings.showUptime, false);
  const go = useGo(navigable);
  const now = useNowCoarse();
  const { data, ts } = useThrottledTopic<DockerPayload>('docker', settings.interval);
  useReportLive(p.setLive, true, ts, DOCKER_MS);
  const { pick, names } = readPick(settings);
  const nameKey = names.join('\u0000');
  const chosen = useMemo(() => {
    const all = data?.containers ?? [];
    if (pick !== 'selected') return [...all].sort((a, b) => a.name.localeCompare(b.name));
    const by = new Map(all.map((c) => [c.name, c]));
    return nameKey
      .split('\u0000')
      .map((n) => by.get(n))
      .filter((c): c is Container => !!c);
  }, [data, pick, nameKey]);
  const problems = useMemo(() => chosen.filter(isProblem), [chosen]);
  // Critical glow (§8.3): a crashed container is crit, an unhealthy or restarting one warn. The single tile only
  // counts the container it shows.
  const tileName = variant === 'single-container-tile' ? (pick === 'selected' ? names[0] : chosen[0]?.name) : undefined;
  const status = useMemo(() => {
    if (!data) return null;
    const shown = variant === 'single-container-tile' ? chosen.filter((c) => c.name === tileName) : chosen;
    return shown.length ? worstStatus(shown.map(matrixTone)) : null;
  }, [data, variant, chosen, tileName]);
  useReportStatus(p.setStatus, status);
  useHeaderExtra(
    p.setHeaderExtra,
    variant === 'status-matrix' && problems.length ? (
      <Pill tone="crit" tip={interactive ? problems.map((c) => c.name).join(', ') : undefined}>
        {problems.length}
      </Pill>
    ) : null,
    [variant, problems.length, problems.map((c) => c.name).join(','), interactive],
  );

  if (!data) return <WidgetSkeleton shape={variant === 'single-container-tile' ? 'value' : 'list'} />;
  const open = go ? (c: Container) => go(`/docker?c=${encodeURIComponent(c.name)}`) : undefined;
  const details = (c: Container) => [showHealth ? healthWord(c.health) : null, showUptime ? (uptimeOf(c, now) !== null ? f.duration(uptimeOf(c, now)) : null) : null, c.restarts > 0 ? t('{n} restarts', { n: f.count(c.restarts) }) : null].filter((x): x is string => !!x);

  if (variant === 'single-container-tile') {
    const want = pick === 'selected' ? names[0] : undefined;
    const c = want ? chosen.find((x) => x.name === want) : chosen[0];
    if (!c)
      return (
        <Content interactive={interactive} className="justify-center">
          {want ? <NotFoundBlock name={want} compact={size.w <= 2} /> : <EmptyNone title={t('No containers')} />}
        </Content>
      );
    const st = stateOf(c);
    return (
      <Content interactive={interactive} className={`justify-end gap-1 ${open ? 'cursor-pointer' : ''}`}>
        <div className="flex min-w-0 items-center gap-2" onClick={open ? () => open(c) : undefined}>
          <StatusLead tone={matrixTone(c)} />
          <span className="truncate text-lg font-medium tracking-tight text-fg-1 @max-[12rem]:text-base">{c.name}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Pill tone={st.tone}>{st.label}</Pill>
          {c.exitCode !== null && st.group === 'error' && <span className="num text-xs text-fg-3">exit {c.exitCode}</span>}
        </div>
        <SubLine parts={details(c)} />
      </Content>
    );
  }

  if (variant === 'problems-only') {
    if (!problems.length)
      return (
        <Content interactive={interactive}>
          <EmptyOk title={t('All containers healthy')} />
        </Content>
      );
    return (
      <Content interactive={interactive}>
        <FitRows
          items={problems}
          row={(c) => {
            const st = stateOf(c);
            return (
              <li key={c.id} className={`grid h-[1.875rem] grid-cols-[0.75rem_minmax(0,1fr)_auto] items-center gap-2.5 text-sm ${open ? 'cursor-pointer rounded-[var(--cc-radius-sm)] hover:bg-surface-2' : ''}`} onClick={open ? () => open(c) : undefined}>
                <StatusLead tone={matrixTone(c)} label={st.label} />
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="truncate text-fg-1">{c.name}</span>
                  <span className="truncate text-xs text-fg-3 @max-[16rem]:hidden">{details(c).join(' · ')}</span>
                </span>
                <Pill tone={st.tone} icon={false}>
                  {st.label}
                </Pill>
              </li>
            );
          }}
        />
      </Content>
    );
  }

  // Status matrix
  const counts = { running: 0, stopped: 0, error: 0 };
  for (const c of chosen) counts[stateOf(c).group]++;
  return (
    <Content interactive={interactive} className="gap-2">
      <div className="min-h-0 flex-1 overflow-hidden">
        <StatusMatrix items={chosen.map((c) => ({ name: c.name, tone: matrixTone(c) }))} />
      </div>
      {size.h >= 2 && (
        <SubLine
          parts={[
            t('{n} running', { n: f.count(counts.running) }),
            counts.stopped ? t('{n} stopped', { n: f.count(counts.stopped) }) : null,
            counts.error ? <span style={{ color: 'var(--cc-crit-text)' }}>{t('{n} with problems', { n: f.count(counts.error) })}</span> : null,
          ]}
        />
      )}
    </Content>
  );
}

export const dkrStatus: WidgetType = {
  type: 'dkr.status',
  category: 'docker',
  name: 'Container Status',
  description: 'Health of chosen containers.',
  icon: HeartPulse,
  size: { w: 4, h: 3, minW: 2, minH: 2 },
  mobileH: 4,
  variants: VARIANTS,
  settings: SETTINGS,
  sources: ['docker.api'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'container', 'status', 'health', 'crashed', 'unhealthy'],
  Component: StatusWidget,
};
