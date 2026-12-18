// Status bar (DESIGN §5.2): always visible, glass, two-line instrument cells.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Search, WifiOff, Pause } from 'lucide-react';
import { useTopic, useLiveMeta, useNowCoarse, setPaused } from '@/lib/live';
import { useMedia } from '@/lib/hooks';
import { usePrefs } from '@/lib/prefs';
import { Pill, Dot, Tip, Kbd } from '@/components/ui';
import * as f from '@/lib/format';
import type { StatusBar as SB } from './types';
import { Signet } from './Signet';
import { openPalette } from './Palette';
import { t, tn } from '@/i18n';

function Cell({ label, children, onClick, tip, className = '' }: { label: string; children: ReactNode; onClick?: () => void; tip?: ReactNode; className?: string }) {
  const el = (
    <button type="button" onClick={onClick} className={`flex h-full min-w-0 flex-col justify-center border-l border-line-1 px-4 text-left ${onClick ? 'hover:bg-surface-2' : 'cursor-default'} ${className}`}>
      <span className="label-micro leading-none">{label}</span>
      <span className="num mt-1 truncate text-sm leading-none text-fg-1">{children}</span>
    </button>
  );
  return tip ? <Tip content={tip} placement="bottom">{el}</Tip> : el;
}

export function Statusbar({ sidebarW }: { sidebarW: string }) {
  const nav = useNavigate();
  const { data: s } = useTopic<SB>('status');
  const meta = useLiveMeta();
  const now = useNowCoarse();
  const kiosk = usePrefs((x) => x.kiosk);
  const [sheet, setSheet] = useState(false);
  const w1440 = useMedia('(min-width: 1440px)');
  const w1024 = useMedia('(min-width: 1024px)');
  const w640 = useMedia('(min-width: 640px)');
  const sysPill = !s ? (
    <Pill tone="off" icon={false}>–</Pill>
  ) : s.alerts.crit ? (
    <Pill tone="crit">{t('{n} critical', { n: s.alerts.crit })}</Pill>
  ) : s.alerts.warn ? (
    <Pill tone="warn">{tn(s.alerts.warn, '{n} warning', '{n} warnings')}</Pill>
  ) : (
    <Pill tone="ok">{t('All normal')}</Pill>
  );
  const tempTone = s?.cpuTemp !== null && s?.cpuTemp !== undefined && s.cpuTemp >= 80 ? (s.cpuTemp >= 95 ? 'crit' : 'warn') : null;
  const live =
    meta.state === 'closed' ? (
      <span className="inline-flex items-center gap-1.5 text-warn-fg"><WifiOff className="size-3.5" />{t('Disconnected')}</span>
    ) : meta.state === 'paused' ? (
      <span className="inline-flex items-center gap-1.5"><Pause className="size-3.5" />{t('Paused')}</span>
    ) : (
      <span className="inline-flex items-center gap-1.5"><span className="cc-live" />Live · 2 s</span>
    );
  const cells = s && (
    <>
      <Cell label={t('System')} className="flex-none" onClick={() => nav('/alerts')}>{sysPill}</Cell>
      {w640 && <Cell label="Uptime" tip={s.uptime ? t('Booted {time}', { time: f.dateTime(Date.now() - s.uptime * 1000) }) : undefined}>{f.duration(s.uptime)}</Cell>}
      {w1024 && (
        <Cell label={t('CPU temp')} onClick={() => nav('/hardware?tab=sensors')}>
          <span className="inline-flex items-center gap-1.5" style={{ color: tempTone ? `var(--cc-${tempTone}-text)` : undefined }}>
            {tempTone && <Dot tone={tempTone} />}
            {f.temp(s.cpuTemp)}
          </span>
        </Cell>
      )}
      {w1440 && (
        <Cell label={t('GPU temp')} onClick={() => nav('/hardware?tab=gpu')} tip={t('The integrated GPU has no sensor of its own; the CPU package temperature is shown. GPUs passed through to a VM report no host telemetry.')}>
          {f.temp(s.gpuTemp.value)} <span className="text-fg-3">{t('= CPU package')}</span>
        </Cell>
      )}
      {w1024 && <Cell label="Container" onClick={() => nav('/docker')}>{s.containers.running} / {s.containers.total}</Cell>}
      {w1440 && <Cell label={t('Connections')} onClick={() => nav('/network?tab=conns')}>{f.count(s.connections)}</Cell>}
      {w640 && (
        <Cell label={t('Critical')} onClick={() => nav('/alerts?level=crit')}>
          <span className="inline-flex items-center gap-1.5" style={{ color: s.alerts.crit ? 'var(--cc-crit-text)' : undefined }}>
            <Dot tone={s.alerts.crit ? 'crit' : 'ok'} />
            {s.alerts.crit}
          </span>
        </Cell>
      )}
      {s.parity && w1440 && (
        <Cell label={t('Parity check')} onClick={() => nav('/storage')}>
          <span className="text-info-fg">{f.dec(s.parity.progressPct, 1)}&#8239;%</span>
        </Cell>
      )}
    </>
  );
  return (
    <header className="cc-statusbar cc-float sticky top-0 z-statusbar flex h-[var(--cc-statusbar-h)] items-stretch border-b border-line-1" data-crit={s?.alerts.crit ? '1' : undefined}>
      <button className="flex flex-none items-center gap-2.5 px-4 text-left hover:bg-surface-2" style={{ width: w1024 && !kiosk ? sidebarW : undefined }} onClick={() => (w640 ? nav('/') : setSheet(!sheet))}>
        <Signet className="size-7" />
        <span className="flex min-w-0 flex-col leading-none">
          <span className="truncate text-sm font-semibold text-fg-1">{s?.name ?? 'Unraid'}</span>
          <span className="num mt-1 truncate text-2xs text-fg-3">{s?.ip ?? '–'}</span>
        </span>
      </button>
      <div className="flex min-w-0 flex-1 items-stretch overflow-hidden">{cells}</div>
      <div className="flex flex-none items-stretch">
        {!kiosk && (w1440 ? (
          <div className="flex items-center border-l border-line-1 px-3">
            <button className="cc-input flex w-60 items-center gap-2 text-left text-fg-3" onClick={openPalette} aria-label={t('Open command palette')}>
              <Search className="size-3.5" /> <span className="flex-1">{t('Search …')}</span> <Kbd>{t('Ctrl K')}</Kbd>
            </button>
          </div>
        ) : (
          <div className="flex items-center border-l border-line-1 px-2">
            <button className="cc-iconbtn" onClick={openPalette} aria-label={t('Search')}><Search /></button>
          </div>
        ))}
        {w640 && (
          <Cell label={t('Data')} onClick={() => setPaused(meta.state !== 'paused')} tip={meta.state === 'paused' ? t('Resume (P)') : t('Pause live updates (P)')}>
            {live}
          </Cell>
        )}
        <Cell label={f.dateShort(now)} tip={s?.tz ? t('Time zone {tz}', { tz: s.tz }) : undefined}>
          <span className="text-[0.9375rem]">{f.time(now)}</span>
        </Cell>
      </div>
      {sheet && !w640 && s && (
        <div className="cc-float-strong fixed inset-x-0 top-[var(--cc-statusbar-h)] z-dialog grid grid-cols-2 gap-px border-b border-line-2 p-2 shadow-dialog" onClick={() => setSheet(false)}>
          {[
            [t('System'), sysPill], ['Uptime', f.duration(s.uptime)], [t('CPU temp'), f.temp(s.cpuTemp)], [t('GPU temp'), `${f.temp(s.gpuTemp.value)} ${t('= CPU package')}`],
            ['Container', `${s.containers.running} / ${s.containers.total}`], [t('Connections'), f.count(s.connections)], [t('Critical'), String(s.alerts.crit)], [t('Data'), live],
          ].map(([l, v], i) => (
            <div key={i} className="px-3 py-2">
              <div className="label-micro">{l as string}</div>
              <div className="num mt-1 text-sm text-fg-1">{v as ReactNode}</div>
            </div>
          ))}
        </div>
      )}
    </header>
  );
}
