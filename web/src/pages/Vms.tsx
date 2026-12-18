// VMs (DESIGN §7.3, read-only): key figures, cards for running VMs, VMs that are shut off, "what if". ?vm= opens details.
import { useMemo, useState } from 'react';
import { t, tn, intlLocale } from '@/i18n';
import { ExternalLink } from 'lucide-react';
import { PageHeader, PageGrid, Panel, Skeleton, ErrorState, SourceState, SourcePill, EmptyState } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { useTopic, useIsStale } from '@/lib/live';
import { useHistory } from '@/lib/series';
import * as f from '@/lib/format';
import type { CpuData, MemBudget, StatusBar, Vm } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { Stat, StatRow, useParam, parsePins, downsample } from './hardware/shared';
import { buildOwners } from './hardware/owners';
import { VmCard } from './vms/VmCard';
import { VmDrawer } from './vms/VmDrawer';
import { OfflineTable, WhatIfPanel } from './vms/Offline';
import { pinOverlaps, isGpu } from './vms/model';

interface VmsResp { vms: Vm[]; q: SourceQ; note?: string }

export default function Vms() {
  const rest = useApi<VmsResp>('/vms');
  const topic = useTopic<VmsResp>('vms');
  const budT = useTopic<MemBudget>('membudget');
  const cpuT = useTopic<CpuData>('cpu');
  const status = useTopic<StatusBar>('status').data;
  const [vmParam, setVm] = useParam('vm');
  const [hover, setHover] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);

  const data = topic.data ?? rest.data;
  const vms = data?.vms ?? [];
  const q = data?.q;
  const stale = useIsStale(topic.ts, 10000);
  const budget = budT.data;
  const threads = cpuT.data?.threads ?? 20;
  const running = useMemo(() => vms.filter((v) => v.running).sort((a, b) => (b.memory ?? 0) - (a.memory ?? 0)), [vms]);
  const off = useMemo(() => vms.filter((v) => !v.running).sort((a, b) => a.name.localeCompare(b.name, intlLocale())), [vms]);
  const owners = useMemo(() => buildOwners(cpuT.data, vms), [cpuT.data?.owners, vms]); // eslint-disable-line react-hooks/exhaustive-deps

  const keys = useMemo(() => running.flatMap((v) => [`vm.${v.name}.cpu`, `vm.${v.name}.rx`, `vm.${v.name}.tx`]), [running.map((v) => v.name).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const extract = useMemo(() => (d: VmsResp) => Object.fromEntries(d.vms.filter((v) => v.running).flatMap((v) => [[`vm.${v.name}.cpu`, v.cpuOfVcpus], [`vm.${v.name}.rx`, v.netRx], [`vm.${v.name}.tx`, v.netTx]])), []);
  const h = useHistory(keys, '1h', 'vms', extract);

  const pinned = new Set(running.flatMap((v) => parsePins(v.pins)));
  const vcpus = running.reduce((a, v) => a + v.vcpus, 0);
  const ram = running.reduce((a, v) => a + (v.memory ?? 0), 0);
  const total = budget?.total;
  const gpus = running.flatMap((v) => v.hostdevs.filter((d) => isGpu(d.name)));
  const devs = running.reduce((a, v) => a + v.hostdevs.length, 0);
  const webgui = status?.ip ? `http://${status.ip}/VMs` : null;
  const open = vms.find((v) => v.name === vmParam) ?? null;

  const header = (
    <PageHeader title="VMs" sub={data ? t('{n} defined · libvirt', { n: vms.length }) : undefined}>
      <span className="whitespace-nowrap text-sm text-fg-3">{t('Read-only. Manage VMs in the Unraid WebGUI.')}</span>
      {webgui && (
        <a href={webgui} target="_blank" rel="noreferrer" className="cc-btn" data-size="sm">
          <ExternalLink /> WebGUI
        </a>
      )}
    </PageHeader>
  );

  if (!data && rest.error)
    return (
      <>
        {header}
        <Panel title="VMs">
          <ErrorState reason={rest.error.message} detail={`GET /api/vms · ${rest.error.status || t('no response')}`} onRetry={rest.reload} />
        </Panel>
      </>
    );
  if (q && (q.state === 'unavailable' || q.state === 'error'))
    return (
      <>
        {header}
        <Panel title="VMs" actions={<SourcePill q={q} />}>
          <SourceState q={q} title={t('VM data not available')} onRetry={rest.reload} />
        </Panel>
      </>
    );

  return (
    <>
      {header}
      <PageGrid>
        <Panel headless live stale={stale} staleTs={topic.ts} className="col-span-full" bodyClassName="!py-3">
          {!data ? (
            <Skeleton className="h-12" />
          ) : (
            <StatRow>
              <Stat label={t('Running')}>
                <span className="val text-2xl tracking-tight text-fg-1">{running.length}</span>
                <span className="num text-sm text-fg-3">/ {vms.length}</span>
              </Stat>
              <Stat label={t('vCPUs assigned')} sub={tn(threads, '{n} thread on host', '{n} threads on host')}>
                <span className="val text-2xl tracking-tight text-fg-1">{vcpus}</span>
                <span className="num text-sm text-fg-3">{tn(pinned.size, 'on {n} thread', 'on {n} threads')}</span>
              </Stat>
              <Stat label={t('RAM assigned')} sub={t('fixed reservation, no swap')}>
                <span className="val text-2xl tracking-tight text-fg-1">{f.ram(ram)}</span>
                <span className="num text-sm text-fg-3">/ {f.ram(total)}</span>
              </Stat>
              <Stat label="Passthrough" sub={gpus.map((g) => g.name).join(', ') || undefined}>
                <span className="val text-2xl tracking-tight text-fg-1">{gpus.length}</span>
                <span className="num text-sm text-fg-3">{gpus.length === 1 ? 'GPU' : 'GPUs'} · {tn(devs, '{n} device', '{n} devices')}</span>
              </Stat>
            </StatRow>
          )}
        </Panel>

        {!data ? (
          <Panel title="VMs" className="col-span-full">
            <Skeleton lines={6} />
          </Panel>
        ) : running.length === 0 ? (
          <Panel title={t('Running VMs')} className="col-span-full">
            <EmptyState title={t('No VM is running')} condition={tn(off.length, '{n} VM is shut off', '{n} VMs are shut off')} />
          </Panel>
        ) : (
          running.map((vm, i) => {
            const own = owners.find((o) => o.vm?.name === vm.name);
            const span = running.length === 1 ? 'md:col-span-12 xl:col-span-16 2xl:col-span-24' : running.length === 2 ? 'md:col-span-6 xl:col-span-8 2xl:col-span-12' : i === 0 ? 'md:col-span-4 xl:col-span-6 2xl:col-span-8' : 'md:col-span-4 xl:col-span-5 2xl:col-span-8';
            return (
              <VmCard
                key={vm.name}
                vm={vm}
                threads={threads}
                exclusive={!!own?.exclusive}
                overlaps={pinOverlaps(vm, vms)}
                stale={stale}
                staleTs={topic.ts}
                onOpen={() => setVm(vm.name)}
                hist={{ cpu: downsample(h.data[`vm.${vm.name}.cpu`], 60), rx: downsample(h.data[`vm.${vm.name}.rx`], 60), tx: downsample(h.data[`vm.${vm.name}.tx`], 60) }}
                className={`col-span-full ${span}`}
              />
            );
          })
        )}

        {data && (
          <>
            <OfflineTable off={off} vms={vms} budget={budget} hover={hover ?? pick} onHover={setHover} onOpen={(n) => setVm(n)} className="col-span-full md:col-span-7 xl:col-span-10 2xl:col-span-15" />
            <WhatIfPanel off={off} vms={vms} budget={budget} selected={hover ?? pick} onSelect={setPick} className="col-span-full md:col-span-5 xl:col-span-6 2xl:col-span-9" />
          </>
        )}
      </PageGrid>
      <VmDrawer vm={open} vms={vms} budget={budget} threads={threads} onClose={() => setVm(null)} />
    </>
  );
}
