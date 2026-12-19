// Container Overview `dkr.overview` (spec §7.8): how many containers run. Read-only.
import { useMemo } from 'react';
import { Boxes } from 'lucide-react';
import { Pill, StatusMatrix } from '@/components/ui';
import { getLatest, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import { t, tn } from '@/i18n';
import type { CpuData, Vm } from '@/shell/types';
import { useThrottledTopic } from '../../data';
import { BigValue, intervalSetting, readBool, SourceErrorBlock, StatLayout, SubLine, WidgetSkeleton } from '../common';
import type { Option, SettingDef, WidgetRenderProps, WidgetType } from '../types';
import { Content, useHeaderExtra, useReportLive } from '../geo/shared';
import { DOCKER_MS, matrixTone, stateOf, type DockerPayload } from './shared';

const VARIANTS: Option[] = [
  { value: 'count-with-status-matrix', label: 'Count with status matrix' },
  { value: 'cpu-ram-overview', label: 'CPU / RAM overview' },
  { value: 'count-only', label: 'Count only' },
];

const SETTINGS: SettingDef[] = [{ key: 'includeVms', tab: 'data', section: 'Source', label: 'Include VMs', control: { kind: 'toggle' }, default: false }, intervalSetting(DOCKER_MS)];

function OverviewWidget(p: WidgetRenderProps) {
  const { settings, interactive, variant, size } = p;
  const includeVms = readBool(settings.includeVms, false);
  const { data, ts } = useThrottledTopic<DockerPayload>('docker', settings.interval);
  const vms = useTopic<{ vms: Vm[] }>(includeVms ? 'vms' : '__none').data?.vms;
  useReportLive(p.setLive, true, ts, DOCKER_MS);

  const sum = useMemo(() => {
    const list = data?.containers ?? [];
    const n = { total: list.length, running: 0, stopped: 0, error: 0, crashed: [] as string[], cpu: 0, mem: 0 };
    for (const c of list) {
      const st = stateOf(c);
      n[st.group]++;
      if (st.group === 'error') n.crashed.push(c.name);
      n.cpu += c.cpu ?? 0;
      n.mem += c.mem ?? 0;
    }
    return n;
  }, [data]);
  const problem = sum.error > 0;
  useHeaderExtra(
    p.setHeaderExtra,
    problem && size.w >= 3 ? (
      <Pill tone="crit" tip={interactive ? sum.crashed.join(', ') : undefined}>
        {tn(sum.error, '{n} problem', '{n} problems')}
      </Pill>
    ) : null,
    [problem, sum.error, sum.crashed.join(','), size.w >= 3, interactive],
  );

  if (!data) return <WidgetSkeleton shape="value" />;
  if (data.q && data.q.state === 'error' && !data.containers.length) return <SourceErrorBlock availability={{ state: 'error', reason: data.q.reason }} />;

  const vmRunning = vms ? vms.filter((v) => v.running).length : null;
  const vmPart = includeVms ? (vms ? t('VMs {running} of {total}', { running: vmRunning ?? 0, total: vms.length }) : t('VMs –')) : null;
  const parts = [
    sum.stopped ? t('{n} stopped', { n: f.count(sum.stopped) }) : null,
    sum.error ? (
      <span style={{ color: 'var(--cc-crit-text)' }}>
        {tn(sum.error, '{n} problem', '{n} problems')}
        {size.w >= 4 && sum.crashed[0] ? ` · ${sum.crashed[0]}` : ''}
      </span>
    ) : null,
    vmPart,
  ];
  const count = (
    <span className="flex items-baseline">
      <BigValue value={sum.running} quantity="count" />
      <span className="cc-unit num text-fg-3">/ {f.count(sum.total)}</span>
    </span>
  );

  if (variant === 'cpu-ram-overview') {
    const threads = getLatest<CpuData>('cpu')?.threads ?? null;
    const cpuHost = threads ? sum.cpu / threads : null;
    return (
      <Content interactive={interactive}>
        <StatLayout
          label={t('Containers {running} / {total}', { running: f.count(sum.running), total: f.count(sum.total) })}
          value={
            <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="flex items-baseline gap-1.5">
                <span className="label-micro">CPU</span>
                <BigValue value={cpuHost ?? sum.cpu} quantity="percent" secondary />
              </span>
              <span className="flex items-baseline gap-1.5">
                <span className="label-micro">RAM</span>
                <BigValue value={sum.mem} quantity="ram" secondary />
              </span>
            </span>
          }
          sub={<SubLine parts={[cpuHost !== null ? t('CPU of the host') : t('100 % = one thread'), ...parts]} />}
        />
      </Content>
    );
  }

  if (variant === 'count-only') {
    return (
      <Content interactive={interactive}>
        <StatLayout label={size.h >= 2 ? t('running') : undefined} value={count} sub={size.h >= 2 ? <SubLine parts={parts} /> : undefined} />
      </Content>
    );
  }

  // Count with status matrix
  const items = data.containers.map((c) => ({ name: c.name, tone: matrixTone(c) }));
  return (
    <Content interactive={interactive}>
      <StatLayout value={count} aside={size.w >= 3 ? <div className="flex justify-end">{<StatusMatrix items={items} />}</div> : undefined} sub={<SubLine parts={[t('{n} running', { n: f.count(sum.running) }), ...parts]} />} />
    </Content>
  );
}

export const dkrOverview: WidgetType = {
  type: 'dkr.overview',
  category: 'docker',
  name: 'Container Overview',
  description: 'How many containers run.',
  icon: Boxes,
  size: { w: 3, h: 2, minW: 2, minH: 2 },
  mobileH: 2,
  variants: VARIANTS,
  settings: SETTINGS,
  sources: ['docker.api'],
  sourceLabel: 'Docker',
  intervalMs: DOCKER_MS,
  defaultLink: '/docker',
  keywords: ['docker', 'containers', 'running', 'count', 'status'],
  Component: OverviewWidget,
};
