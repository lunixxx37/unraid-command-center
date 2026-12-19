// Control pill of presentation mode (spec §10.2, mockup presentation.html): bottom centre, 52 px, glass with 24 px
// blur, radius 14 px. Previous · Pause/Resume rotation · Next · name · position dots · "Next: <name> in 18 s" ·
// live state · clock toggle · Enter fullscreen · Exit Esc. With one dashboard: name · live state · Exit.
// Sizes are px on purpose: the presentation scales the root font size for the dashboard, the controls keep their size.
import { forwardRef, type ReactNode } from 'react';
import { Clock3, Maximize, Pause, Play, SkipBack, SkipForward, WifiOff, X } from 'lucide-react';
import { useLiveMeta, useNowCoarse } from '@/lib/live';
import { secondsLeft, type RotationClock } from './rotation';
import { t } from '@/i18n';

export interface ControlPillProps {
  visible: boolean;
  name: string;
  /** shown dashboard is the editor's draft (§10.2 "Draft") */
  draft: boolean;
  /** rotation list (ids) and names, for dots and "Next:" */
  order: string[];
  names: Record<string, string>;
  currentId: string;
  rotating: boolean;
  paused: boolean;
  nextName: string | null;
  /** rotation clock and interval, for "Next: <name> in <n> s" */
  clock: RotationClock;
  intervalMs: number;
  clockOn: boolean;
  canFullscreen: boolean;
  onPrev: () => void;
  onNext: () => void;
  onTogglePause: () => void;
  onJump: (id: string) => void;
  onToggleClock: () => void;
  onFullscreen: () => void;
  onExit: () => void;
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}

const MAX_DOTS = 12;

function PillButton({ label, keyHint, onClick, pressed, children }: { label: string; keyHint?: string; onClick: () => void; pressed?: boolean; children: ReactNode }) {
  const tip = keyHint ? `${label} · ${keyHint}` : label;
  return (
    <button type="button" className="cd-pr-btn" aria-label={label} title={tip} aria-pressed={pressed} onClick={onClick}>
      {children}
    </button>
  );
}

function LiveState() {
  const state = useLiveMeta((s) => s.state);
  if (state === 'closed')
    return (
      <span className="cd-pr-live" data-tone="warn">
        <WifiOff aria-hidden className="cd-pr-ico-sm" />
        {t('Disconnected')}
      </span>
    );
  if (state === 'connecting')
    return (
      <span className="cd-pr-live" data-tone="muted">
        <span className="cd-pr-livedot" data-off="1" aria-hidden />
        {t('Connecting …')}
      </span>
    );
  return (
    <span className="cd-pr-live">
      <span className="cd-pr-livedot" aria-hidden />
      Live
    </span>
  );
}

/** "Next: <name> in <n> s" as one translatable sentence; the seconds are set in the number face. */
function NextIn({ name, clock, intervalMs }: { name: string; clock: RotationClock; intervalMs: number }) {
  // ticks once per second here, so the pill's parent does not re-render every second
  const now = useNowCoarse();
  const seconds = secondsLeft(clock, now, intervalMs);
  const s = t('Next: {name} in {n} s', { name });
  const at = s.lastIndexOf('{n}');
  if (at < 0) return <>{t('Next: {name} in {n} s', { name, n: seconds })}</>;
  return (
    <>
      {s.slice(0, at)}
      <span className="cd-pr-secs num">{seconds}</span>
      {s.slice(at + 3)}
    </>
  );
}

export const ControlPill = forwardRef<HTMLDivElement, ControlPillProps>(function ControlPill(p, ref) {
  const many = p.order.length > 1;
  const idx = p.order.indexOf(p.currentId);
  return (
    <div
      ref={ref}
      className="cd-pr-pill"
      data-visible={p.visible ? '1' : undefined}
      role="group"
      aria-label={t('Presentation controls')}
      onPointerEnter={p.onPointerEnter}
      onPointerLeave={p.onPointerLeave}
    >
      {many && (
        <>
          <PillButton label={t('Previous')} keyHint="←" onClick={p.onPrev}>
            <SkipBack aria-hidden />
          </PillButton>
          <PillButton label={p.paused ? t('Resume rotation') : t('Pause rotation')} keyHint={t('Space')} onClick={p.onTogglePause}>
            {p.paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </PillButton>
          <PillButton label={t('Next')} keyHint="→" onClick={p.onNext}>
            <SkipForward aria-hidden />
          </PillButton>
          <span className="cd-pr-sep" aria-hidden />
        </>
      )}
      <span className="cd-pr-name" title={p.name}>
        {p.name}
      </span>
      {p.draft && <span className="cd-pr-tag">{t('Draft')}</span>}
      {many &&
        (p.order.length <= MAX_DOTS ? (
          <span className="cd-pr-dots" role="group" aria-label={t('Dashboard {i} of {n}', { i: idx + 1, n: p.order.length })}>
            {p.order.map((id, i) => (
              <button
                key={id}
                type="button"
                className="cd-pr-dot"
                data-on={id === p.currentId ? '1' : undefined}
                aria-current={id === p.currentId ? 'true' : undefined}
                aria-label={`${i + 1} · ${p.names[id] ?? ''}`}
                title={`${p.names[id] ?? ''} · ${i + 1}`}
                tabIndex={-1}
                onClick={() => p.onJump(id)}
              />
            ))}
          </span>
        ) : (
          <span className="cd-pr-count num">
            {idx + 1} / {p.order.length}
          </span>
        ))}
      {many && p.nextName !== null && (
        <span className="cd-pr-next" aria-live="off">
          {p.rotating && !p.paused ? <NextIn name={p.nextName} clock={p.clock} intervalMs={p.intervalMs} /> : t('Next: {name}', { name: p.nextName })}
        </span>
      )}
      <span className="cd-pr-sep" aria-hidden />
      <LiveState />
      <span className="cd-pr-sep" aria-hidden />
      <PillButton label={p.clockOn ? t('Hide clock') : t('Show clock')} onClick={p.onToggleClock} pressed={p.clockOn}>
        <Clock3 aria-hidden />
      </PillButton>
      {p.canFullscreen && (
        <button type="button" className="cd-pr-textbtn" onClick={p.onFullscreen}>
          <Maximize aria-hidden />
          {t('Enter fullscreen')}
        </button>
      )}
      <button type="button" className="cd-pr-textbtn" data-exit="1" onClick={p.onExit} aria-keyshortcuts="Escape">
        <X aria-hidden />
        {t('Exit')}
        <kbd className="cd-pr-kbd">Esc</kbd>
      </button>
    </div>
  );
});
