// Hardware (DESIGN §7.2): one continuous page with anchor tabs CPU · RAM · GPU · Sensors; one time range for all charts.
import { useEffect, useMemo, useRef } from 'react';
import { t, tn } from '@/i18n';
import { PageHeader, PageGrid, Segmented, Tabs, ErrorState, Panel } from '@/components/ui';
import { useApi, useMedia } from '@/lib/hooks';
import { useTopic } from '@/lib/live';
import type { Range } from '@/lib/series';
import type { CpuData, MemData, MemBudget, Sensor, GpuData, Vm, StorageData } from '@/shell/types';
import type { SourceQ } from '@/components/ui/states';
import { useRangeParam, useParam } from './hardware/shared';
import { buildOwners } from './hardware/owners';
import { CpuHead, CpuHistory, ThreadGrid, TempPower, type PowerTopic } from './hardware/Cpu';
import { ThreadHistory } from './hardware/ThreadHistory';
import { RamBudgetPanel, RamHistory } from './hardware/Ram';
import { IgpuPanel, DgpuPanel, SriovPanel } from './hardware/Gpu';
import { SensorsPanel } from './hardware/Sensors';

interface HardwareResp {
  cpu: CpuData | null;
  mem: MemData | null;
  sensors: Sensor[];
  gpu: GpuData;
  power: PowerTopic | null;
  membudget: MemBudget | null;
  q: Record<string, SourceQ>;
}

const RANGES: { value: Range; label: string }[] = [
  { value: '1h', label: '1 h' },
  { value: '6h', label: '6 h' },
  { value: '24h', label: '24 h' },
  { value: '7d', label: '7 d' },
];
type Tab = 'cpu' | 'ram' | 'gpu' | 'sensors';
const TABS: { value: Tab; label: string }[] = [
  { value: 'cpu', label: 'CPU' },
  { value: 'ram', label: 'RAM' },
  { value: 'gpu', label: 'GPU' },
  { value: 'sensors', label: 'Sensors' },
];

export default function Hardware() {
  const [range, setRange] = useRangeParam(RANGES);
  const [tabRaw, setTab] = useParam('tab');
  const [threadRaw, setThread] = useParam('thread');
  const tab = (TABS.some((x) => x.value === tabRaw) ? tabRaw : 'cpu') as Tab;
  const tabs = TABS.map((x) => ({ ...x, label: t(x.label) }));
  const ranges = RANGES.map((x) => ({ ...x, label: t(x.label) }));
  const selected = threadRaw !== null && /^\d+$/.test(threadRaw) ? Number(threadRaw) : null;
  const mobile = useMedia('(max-width: 639px)');

  const rest = useApi<HardwareResp>('/hardware');
  const cpuT = useTopic<CpuData>('cpu');
  const memT = useTopic<MemData>('mem');
  const budT = useTopic<MemBudget>('membudget');
  const senT = useTopic<{ sensors: Sensor[]; fans: SourceQ }>('sensors');
  const gpuT = useTopic<GpuData>('gpu');
  const powT = useTopic<PowerTopic>('power');
  const vmsT = useTopic<{ vms: Vm[] }>('vms');
  const stoT = useTopic<StorageData>('storage');

  const cpu = cpuT.data ?? rest.data?.cpu ?? undefined;
  const mem = memT.data ?? rest.data?.mem ?? undefined;
  const budget = budT.data ?? rest.data?.membudget ?? undefined;
  const sensors = senT.data?.sensors ?? rest.data?.sensors;
  const gpu = gpuT.data ?? rest.data?.gpu;
  const power = powT.data ?? rest.data?.power ?? undefined;
  const vms = vmsT.data?.vms;
  const owners = useMemo(() => buildOwners(cpu, vms), [cpu?.owners, vms]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownersKey = owners.map((o) => `${o.label}:${o.cpus.join('.')}:${o.kind}:${o.exclusive}`).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableOwners = useMemo(() => owners, [ownersKey]);
  const threads = cpu?.threads ?? 20;

  // Anchors: ?tab= scrolls to the section (the status bar links to ?tab=sensors and ?tab=gpu)
  const anchors = { cpu: useRef<HTMLDivElement>(null), ram: useRef<HTMLDivElement>(null), gpu: useRef<HTMLDivElement>(null), sensors: useRef<HTMLDivElement>(null) };
  const lastTab = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastTab.current === tabRaw) return;
    const initial = lastTab.current === undefined;
    lastTab.current = tabRaw;
    if (initial && !tabRaw) return;
    const target = anchors[tab];
    setTimeout(() => target.current?.scrollIntoView({ behavior: initial ? 'auto' : 'smooth', block: 'start' }), initial ? 300 : 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabRaw]);

  const anchorCls = 'scroll-mt-[calc(var(--cc-statusbar-h)+1rem)]';

  if (rest.error && !cpu)
    return (
      <>
        <PageHeader title="Hardware" />
        <Panel title="Hardware">
          <ErrorState reason={rest.error.message} detail={`GET /api/hardware · ${rest.error.status || t('no response')}`} onRetry={rest.reload} />
        </Panel>
      </>
    );

  return (
    <>
      <PageHeader title="Hardware" sub={cpu ? [cpu.model, tn(cpu.threads, '{n} thread', '{n} threads'), gpu?.igpu?.name, gpu?.dgpu?.name].filter(Boolean).join(' · ') : undefined}>
        <Tabs value={tab} tabs={tabs} onChange={(v) => setTab(v, true)} className="max-sm:hidden" />
        <Segmented label={t('Time range')} value={range} options={ranges} onChange={setRange} />
      </PageHeader>
      <PageGrid>
        <div ref={anchors.cpu} className={`col-span-full max-md:order-1 ${anchorCls}`}>
          <CpuHead cpu={cpu} ts={cpuT.ts} power={power} />
        </div>
        <CpuHistory owners={stableOwners} threads={threads} range={range} className="col-span-full max-md:order-3 md:col-span-7 md:min-h-[24.75rem] xl:col-span-10 2xl:col-span-15" />
        <ThreadGrid cpu={cpu} ts={cpuT.ts} owners={stableOwners} selected={selected} onSelect={(id) => setThread(id === null ? null : String(id), true)} className="col-span-full max-md:order-4 md:col-span-5 xl:col-span-6 2xl:col-span-9" />
        {mobile ? (
          <Panel title={t('Thread history')} className="col-span-full max-md:order-10">
            <p className="text-sm text-fg-3">{t('Available on larger screens.')}</p>
          </Panel>
        ) : (
          <ThreadHistory owners={stableOwners} threads={threads} range={range} selected={selected} onSelect={(id) => setThread(selected === id ? null : String(id), true)} className="col-span-full max-md:order-10 md:col-span-7 xl:col-span-10 2xl:col-span-15" />
        )}
        <TempPower range={range} powerQ={power?.q ?? cpu?.powerQ} className="col-span-full max-md:order-11 md:col-span-5 md:min-h-[20.5rem] xl:col-span-6 2xl:col-span-9" />

        <div ref={anchors.ram} className={`col-span-full max-md:order-2 md:col-span-6 xl:col-span-9 2xl:col-span-14 ${anchorCls}`}>
          <RamBudgetPanel budget={budget} mem={mem} ts={budT.ts} className="h-full" />
        </div>
        <RamHistory mem={mem} budget={budget} range={range} className="col-span-full max-md:order-5 md:col-span-6 md:min-h-[24.75rem] xl:col-span-7 2xl:col-span-10" />

        <div ref={anchors.gpu} className={`col-span-full max-md:order-6 md:col-span-6 xl:col-span-8 2xl:col-span-12 ${anchorCls}`}>
          <IgpuPanel gpu={gpu} ts={gpuT.ts} className="h-full" />
        </div>
        <DgpuPanel gpu={gpu} vms={vms} className="col-span-full max-md:order-7 sm:col-span-4 md:col-span-3 xl:col-span-4 2xl:col-span-6" />
        <SriovPanel gpu={gpu} className="col-span-full max-md:order-8 sm:col-span-4 md:col-span-3 xl:col-span-4 2xl:col-span-6" />

        <div ref={anchors.sensors} className={`col-span-full max-md:order-9 ${anchorCls}`}>
          <SensorsPanel sensors={sensors} fans={senT.data?.fans} ts={senT.ts} storage={stoT.data} />
        </div>
      </PageGrid>
    </>
  );
}
