// Overlays of presentation mode (spec §10.1, §10.2): clock / date, critical alert banner, connection pill,
// start hint, rotation progress line and short notices above the control pill. Layers (DS §4.6): clock and
// progress line `sticky` · hint, notices and connection pill `statusbar` · alert banner `banner`.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CircleCheck, OctagonAlert, WifiOff } from 'lucide-react';
import { useLiveMeta, useNowCoarse, useTopic } from '@/lib/live';
import * as f from '@/lib/format';
import type { Alert } from '@/shell/types';
import type { PresentationSettings } from '../model/types';
import { t, tn } from '@/i18n';

// ---------------------------------------------------------------------------------------------------------------
// Clock / date

export function ClockOverlay({ mode, pos, belowBanner }: { mode: Exclude<PresentationSettings['clock'], 'off'>; pos: PresentationSettings['clockPos']; belowBanner: boolean }) {
  const now = useNowCoarse();
  return (
    <div className="cd-pr-clock num" data-pos={pos} data-banner={belowBanner ? '1' : undefined} aria-hidden>
      <span className="cd-pr-clock-time">{f.time(now)}</span>
      {mode === 'datetime' && <span className="cd-pr-clock-date">{f.date(now)}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Critical alert banner (global, never forces the rotation; no sound)

/** Open critical alerts from the live `alerts` topic, newest first. */
export function useCriticalAlerts(): Alert[] {
  const { data } = useTopic<Alert[]>('alerts');
  if (!Array.isArray(data)) return [];
  return data.filter((a) => a && a.level === 'crit' && !a.ended && !a.archived).sort((a, b) => (b.started ?? 0) - (a.started ?? 0));
}

/**
 * Subject shown after the alert title, or null when the title already names it. The server composes most
 * titles with the subject ("Container crashed: cool_wright", "SMART: disk3"), and the Alerts page shows the
 * title alone; the subject is only added where it says something the title does not (e.g. the address of
 * "Login from a public address").
 */
export function alertBannerSubject(a: Pick<Alert, 'title' | 'subject'>): string | null {
  const s = a.subject?.trim();
  if (!s) return null;
  return (a.title ?? '').toLocaleLowerCase().includes(s.toLocaleLowerCase()) ? null : s;
}

export function AlertBanner({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) return null;
  const first = alerts[0];
  const more = alerts.length - 1;
  const subject = alertBannerSubject(first);
  return (
    <div className="cd-pr-alert" role="alert">
      <OctagonAlert aria-hidden className="cd-pr-alert-ico" />
      <span className="cd-pr-alert-title">{first.title}</span>
      {subject && <span className="cd-pr-alert-sub">{subject}</span>}
      {more > 0 && <span className="cd-pr-alert-more">{tn(more, '+{n} more critical alert', '+{n} more critical alerts')}</span>}
      <span className="cd-pr-alert-time num">{t('since {time}', { time: f.timeShort(first.started) })}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Connection pill (replaces the app banner while presenting)

export function ConnectionPill() {
  // only the fields it shows: `lastMessage` changes with every WebSocket batch (PERF-10)
  const state = useLiveMeta((s) => s.state);
  const disconnectedSince = useLiveMeta((s) => s.disconnectedSince);
  const reconnectedAt = useLiveMeta((s) => s.reconnectedAt);
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (!reconnectedAt) return;
    setOk(true);
    const h = setTimeout(() => setOk(false), 2000);
    return () => clearTimeout(h);
  }, [reconnectedAt]);
  if (state === 'closed' && disconnectedSince)
    return (
      <div className="cd-pr-conn" data-tone="warn" role="status" aria-live="polite">
        <WifiOff aria-hidden />
        {t('Disconnected · retrying')}
      </div>
    );
  if (ok)
    return (
      <div className="cd-pr-conn" data-tone="ok" role="status" aria-live="polite">
        <CircleCheck aria-hidden />
        {t('Reconnected')}
      </div>
    );
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Start hint (first 4 s)

export function StartHint({ visible }: { visible: boolean }) {
  const s = t('Press {key} to exit · move the pointer for controls');
  const at = s.indexOf('{key}');
  return (
    <div className="cd-pr-hint" data-visible={visible ? '1' : undefined} aria-hidden={!visible}>
      {at < 0 ? (
        s
      ) : (
        <>
          {s.slice(0, at)}
          <kbd className="cd-pr-kbd">Esc</kbd>
          {s.slice(at + 5)}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Notice above the control pill (wake lock over HTTP, content below the screen edge)

export function PresentNote({ visible, icon, children }: { visible: boolean; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="cd-pr-note" data-visible={visible ? '1' : undefined} role="status" aria-live="polite">
      {icon}
      <span>{children}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Rotation progress line: 2 px in the Primary colour along the bottom edge, linear over the interval; stops and
// turns text-3 while paused; with reduced motion it advances in steps of one second (§14).

interface ProgressProps {
  intervalMs: number;
  /** elapsed time of the interval; read once when `runKey` changes (switch or resume) */
  elapsedMs: number;
  paused: boolean;
  reduced: boolean;
  /** changes on every switch and every resume, which restarts the animation at `elapsedMs` */
  runKey: string;
}

export function ProgressLine(p: ProgressProps) {
  return <ProgressBar key={`${p.runKey}:${p.reduced ? 1 : 0}:${p.intervalMs}`} {...p} />;
}

function ProgressBar({ intervalMs, elapsedMs, paused, reduced }: ProgressProps) {
  const [startAt] = useState(() => Math.min(Math.max(0, elapsedMs), intervalMs));
  const steps = Math.max(1, Math.round(intervalMs / 1000));
  const style: CSSProperties = {
    animationDuration: `${intervalMs}ms`,
    animationDelay: `${-startAt}ms`,
    animationTimingFunction: reduced ? `steps(${steps}, end)` : 'linear',
    animationPlayState: paused ? 'paused' : 'running',
  };
  return <div className="cd-pr-progress" data-paused={paused ? '1' : undefined} style={style} aria-hidden />;
}
