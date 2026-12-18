// Settings (DESIGN §7.13): sub-navigation on the left (sticky), forms on the right (max. 56 rem). Server settings are
// collected and saved via a sticky bar; appearance takes effect immediately and locally (language is also saved on the server).
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { PageHeader, Button, Skeleton, ErrorState, Panel, toast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useApi, useMedia } from '@/lib/hooks';
import { diffCount, type AppSettings, type SettingsResp, type Patch } from './settings/ui';
import { Polling, Retention, Thresholds, PingTargets, SensorNames, VpnContainers, ContainerLogs, ServiceChecks, GeoIp, NotifyLink } from './settings/sections';
import { Account, Sessions } from './settings/account';
import { Appearance, Sources, About } from './settings/info';
import { t, tn, useLocale } from '@/i18n';

type TabId = 'appearance' | 'polling' | 'retention' | 'thresholds' | 'ping' | 'sensors' | 'vpn' | 'logs' | 'checks' | 'geo' | 'notify' | 'account' | 'sessions' | 'sources' | 'about';
interface TabDef { id: TabId; label: string; hint: string; group: string; server?: (keyof AppSettings)[] }
/** Tab list; built at render time so labels follow the active language. */
const getTabs = (): TabDef[] => [
  { id: 'appearance', label: t('Appearance'), hint: t('Language, theme, density, motion'), group: t('Interface') },
  { id: 'polling', label: t('Polling'), hint: t('Intervals per group'), group: t('Collection'), server: ['intervals'] },
  { id: 'retention', label: t('Retention'), hint: t('History, logs, access'), group: t('Collection'), server: ['retention'] },
  { id: 'thresholds', label: t('Thresholds'), hint: t('Warning and critical'), group: t('Collection'), server: ['thresholds'] },
  { id: 'ping', label: t('Ping targets'), hint: t('Gateway, DNS, internet'), group: t('Collection'), server: ['pingTargets'] },
  { id: 'sensors', label: t('Sensor names'), hint: t('custom labels'), group: t('Collection'), server: ['sensorNames'] },
  { id: 'vpn', label: t('VPN containers'), hint: t('for the Geo Map'), group: t('Collection'), server: ['vpnContainers'] },
  { id: 'logs', label: t('Container logs'), hint: t('Rate limit, exclusions'), group: t('Collection'), server: ['logs'] },
  { id: 'checks', label: t('Service checks'), hint: t('custom URLs'), group: t('Collection'), server: ['serviceChecks'] },
  { id: 'geo', label: t('Geo IP'), hint: t('Database, license'), group: t('Collection'), server: ['geo'] },
  { id: 'notify', label: t('Notifications'), hint: t('Channels under Alerts'), group: t('Collection') },
  { id: 'account', label: t('Account'), hint: t('Password, sign out'), group: t('Access') },
  { id: 'sessions', label: t('Sessions'), hint: t('signed-in devices'), group: t('Access') },
  { id: 'sources', label: t('Data sources'), hint: t('State of all sources'), group: t('System') },
  { id: 'about', label: t('About'), hint: t('Version, permissions, audit log'), group: t('System') },
];
const SERVER_KEYS: (keyof AppSettings)[] = ['intervals', 'retention', 'thresholds', 'pingTargets', 'sensorNames', 'vpnContainers', 'logs', 'serviceChecks', 'geo'];

export default function Settings() {
  const [sp, setSp] = useSearchParams();
  const mobile = useMedia('(max-width: 639px)');
  useLocale();
  const TABS = getTabs();
  const raw = sp.get('tab');
  const tab: TabId | null = TABS.some((x) => x.id === raw) ? (raw as TabId) : mobile ? null : 'appearance';
  const go = (id: TabId | null) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      id ? n.set('tab', id) : n.delete('tab');
      return n;
    });

  const { data, error, reload } = useApi<SettingsResp>('/settings');
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setDraft(structuredClone(data.settings));
  }, [data]);
  const patch: Patch = (k, v) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const changedKeys = useMemo(() => (data && draft ? SERVER_KEYS.filter((k) => diffCount(data.settings[k], draft[k]) > 0) : []), [data, draft]);
  const changes = useMemo(() => (data && draft ? changedKeys.reduce((n, k) => n + diffCount(data.settings[k], draft[k]), 0) : 0), [changedKeys, data, draft]);

  useEffect(() => {
    if (!changes) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [changes]);

  const save = async () => {
    if (!draft) return;
    if (document.querySelector('[data-settings-form] [aria-invalid="true"]')) {
      toast({ tone: 'warn', title: t('Invalid input'), detail: t('Fields marked in red are outside the allowed range.') });
      return;
    }
    setSaving(true);
    try {
      await api.put('/settings', Object.fromEntries(changedKeys.map((k) => [k, draft[k]])));
      toast({ tone: 'ok', title: tn(changes, '{n} change saved', '{n} changes saved') });
      reload();
    } catch (e) {
      toast({ tone: 'crit', title: t('Saving failed'), detail: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const cur = TABS.find((x) => x.id === tab);
  const serverTab = !!cur?.server;
  const dirtyTabs = new Set(TABS.filter((x) => x.server?.some((k) => changedKeys.includes(k))).map((x) => x.id));

  const content = (): ReactNode => {
    if (!tab) return null;
    if (serverTab) {
      if (error && !data) return <Panel title={cur!.label}><ErrorState reason={t('The settings could not be loaded.')} detail={error.message} onRetry={reload} /></Panel>;
      if (!draft) return <Panel title={cur!.label}><Skeleton lines={7} /></Panel>;
      const P = { s: draft, patch };
      switch (tab) {
        case 'polling': return <Polling {...P} />;
        case 'retention': return <Retention {...P} />;
        case 'thresholds': return <Thresholds {...P} />;
        case 'ping': return <PingTargets {...P} />;
        case 'sensors': return <SensorNames {...P} />;
        case 'vpn': return <VpnContainers {...P} />;
        case 'logs': return <ContainerLogs {...P} />;
        case 'checks': return <ServiceChecks {...P} />;
        case 'geo': return <GeoIp {...P} />;
      }
    }
    switch (tab) {
      case 'appearance': return <Appearance />;
      case 'notify': return <NotifyLink />;
      case 'account': return <Account />;
      case 'sessions': return <Sessions />;
      case 'sources': return <Sources />;
      case 'about': return <About />;
    }
    return null;
  };

  const groups = [...new Set(TABS.map((x) => x.group))];
  const nav = (
    <nav aria-label={t('Settings')} className={mobile ? 'flex flex-col gap-3' : 'sticky top-[calc(var(--cc-statusbar-h)+1rem)] flex flex-col gap-3'}>
      {groups.map((g) => (
        <div key={g}>
          <div className="label-micro mb-1 px-2">{g}</div>
          <ul className={mobile ? 'cc-panel flex-col' : 'flex flex-col gap-px'}>
            {TABS.filter((x) => x.group === g).map((x) => {
              const active = x.id === tab;
              return (
                <li key={x.id} className={mobile ? 'border-b border-line-1 last:border-0' : undefined}>
                  <button
                    type="button"
                    onClick={() => go(x.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-center gap-2 rounded-[var(--cc-radius-md)] px-2 text-left text-sm transition-colors ${mobile ? 'min-h-11 px-4' : 'h-8'} ${active ? 'bg-accent-bg text-accent-fg' : 'text-fg-2 hover:bg-surface-2 hover:text-fg-1'}`}
                    style={active ? { boxShadow: 'inset 2px 0 0 var(--cc-accent)' } : undefined}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{x.label}</span>
                      {mobile && <span className="block truncate text-xs text-fg-3">{x.hint}</span>}
                    </span>
                    {dirtyTabs.has(x.id) && <span className="cc-dot" data-tone="info" aria-label={t('unsaved changes')} />}
                    {mobile && <ChevronRight className="size-4 text-fg-3" aria-hidden />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <>
      <PageHeader title="Settings" sub={cur ? cur.hint : t('Collection, appearance, access and system state')} />
      <div className="cc-page-enter grid gap-6 sm:grid-cols-[12.5rem_minmax(0,1fr)]">
        {(!mobile || !tab) && <aside>{nav}</aside>}
        {tab && (
          <div className="flex min-w-0 max-w-[56rem] flex-col gap-[var(--cc-gap)]" data-settings-form>
            {mobile && (
              <button type="button" className="inline-flex items-center gap-1 self-start text-sm text-accent-fg" onClick={() => go(null)}>
                <ChevronLeft className="size-4" aria-hidden /> {t('All settings')}
              </button>
            )}
            {content()}
          </div>
        )}
      </div>
      {changes > 0 && <div className="h-16" aria-hidden />}
      {changes > 0 && (
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-sticky flex justify-end max-sm:bottom-[calc(var(--cc-bottombar-h)+0.75rem)]">
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-[var(--cc-radius-lg)] border border-line-2 bg-surface-3 px-4 py-2.5 shadow-popover" role="status" aria-live="polite">
            <span className="text-sm text-fg-1">
              <span className="num">{changes}</span> {changes === 1 ? t('unsaved change') : t('unsaved changes')}
            </span>
            <Button variant="tertiary" size="sm" onClick={() => data && setDraft(structuredClone(data.settings))} disabled={saving}>{t('Discard')}</Button>
            <Button variant="primary" size="sm" onClick={save} disabled={saving}>{saving ? t('Saving …') : t('Save')}</Button>
          </div>
        </div>
      )}
    </>
  );
}
