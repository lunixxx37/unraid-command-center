// Save state indicator (spec §11.1): fixed place and width (176 px), two lines in instrument-bar style, the
// full sentence in the tooltip, aria-live="polite" only when the state kind changes.
//
// | State                    | Icon                    | Line 1                 | Line 2                    |
// | Saved                    | check, ok-text          | Saved                  | 16:02:11                  |
// | Unsaved changes          | hollow accent ring      | Unsaved changes        | draft kept 16:19:40       |
// | Storing the draft        | spinning loader         | Unsaved changes        | storing draft…            |
// | Saving…                  | spinning loader         | Saving…                | –                         |
// | Offline – kept locally   | cloud-off, warn-text    | Offline – kept locally | retrying in 8 s (click)   |
// | Could not save           | unplug, crit-text       | Could not save         | reason (click → popover)  |
// | Changed elsewhere        | git-compare, warn-text  | Changed elsewhere      | 16:20 · resolve (click)   |

import { useEffect, useRef, useState } from 'react';
import { Check, CloudOff, GitCompare, LoaderCircle, Unplug } from 'lucide-react';
import { Popover, Tip, Button } from '@/components/ui';
import { t } from '@/i18n';
import { time, timeShort, DASH } from '@/lib/format';
import { useEditor } from '../store';
import type { SaveState as SaveStateValue } from '../store-types';

export interface SaveStateProps {
  /** narrower box for compact toolbars (default 176 px) */
  compact?: boolean;
  /** phone toolbar: the icon only (both lines stay in the tooltip and the accessible name) */
  iconOnly?: boolean;
  /** last explicit action ('save' when the user pressed Save; "Try again" repeats it) */
  lastAction: 'save' | 'store';
  onRetrySave: () => void;
  /** focus the conflict bar above the canvas ("resolve") */
  onResolve: () => void;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const h = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(h);
  }, [active]);
  return now;
}

interface View {
  icon: React.ReactNode;
  line1: string;
  line2: string;
  tip: string;
  /** click behaviour */
  click: 'retry' | 'details' | 'resolve' | null;
  tone: 'fg' | 'warn' | 'crit';
}

function view(s: SaveStateValue, ctx: { savedAt: number; name: string; now: number; conflictAt: number | null }): View {
  const spin = <LoaderCircle className="size-3.5 animate-spin text-fg-2 motion-reduce:animate-none" aria-hidden />;
  const ring = <span className="block size-2 rounded-full shadow-[inset_0_0_0_2px_var(--cc-accent)]" aria-hidden />;
  const savedClock = ctx.savedAt ? time(ctx.savedAt) : DASH;
  switch (s.kind) {
    case 'saved':
      return {
        icon: <Check className="size-3.5 text-ok-fg" aria-hidden />,
        line1: t('Saved'),
        line2: s.at ? time(s.at) : DASH,
        tip: t('Saved at {time}. Viewers see this version.', { time: s.at ? time(s.at) : DASH }),
        click: null,
        tone: 'fg',
      };
    case 'unsaved':
      return {
        icon: ring,
        line1: t('Unsaved changes'),
        line2: s.draftAt ? t('draft kept {time}', { time: time(s.draftAt) }) : t('draft not stored yet'),
        tip: s.draftAt
          ? t('Draft stored on the server at {time}. Viewers still see the version saved at {saved}.', { time: time(s.draftAt), saved: savedClock })
          : t('The draft is kept in this browser and stored on the server in a moment. Viewers still see the version saved at {saved}.', { saved: savedClock }),
        click: null,
        tone: 'fg',
      };
    case 'storing':
      return {
        icon: spin,
        line1: t('Unsaved changes'),
        line2: t('storing draft…'),
        tip: t('Storing the draft on the server. Viewers still see the version saved at {saved}.', { saved: savedClock }),
        click: null,
        tone: 'fg',
      };
    case 'saving':
      return {
        icon: spin,
        line1: t('Saving…'),
        line2: DASH,
        tip: t('Saving. Viewers will see this version once it is saved.'),
        click: null,
        tone: 'fg',
      };
    case 'offline': {
      const sec = Math.max(0, Math.ceil((s.retryAt - ctx.now) / 1000));
      return {
        icon: <CloudOff className="size-3.5 text-warn-fg" aria-hidden />,
        line1: t('Offline – kept locally'),
        line2: sec > 0 ? t('retrying in {n} s', { n: sec }) : t('retrying…'),
        tip: t('The server cannot be reached. The draft is kept in this browser and stored as soon as the server answers. Click to retry now.'),
        click: 'retry',
        tone: 'warn',
      };
    }
    case 'failed':
      return {
        icon: <Unplug className="size-3.5 text-crit-fg" aria-hidden />,
        line1: t('Could not save'),
        line2: s.message,
        tip: t('The server answered with an error: {reason}. Click for details.', { reason: s.message }),
        click: 'details',
        tone: 'crit',
      };
    case 'conflict': {
      const at = ctx.conflictAt ?? s.at;
      return {
        icon: <GitCompare className="size-3.5 text-warn-fg" aria-hidden />,
        line1: t('Changed elsewhere'),
        line2: t('{time} · resolve', { time: timeShort(at) }),
        tip:
          s.reason === 'saved-elsewhere'
            ? t('‘{name}’ was saved elsewhere at {time}. Choose how to continue in the bar above the canvas.', { name: ctx.name, time: timeShort(at) })
            : t('A draft from this browser ({time}) differs from the stored one. Choose which one to keep in the bar above the canvas.', { time: timeShort(at) }),
        click: 'resolve',
        tone: 'warn',
      };
    }
  }
}

export function SaveState({ compact, iconOnly, lastAction, onRetrySave, onResolve }: SaveStateProps) {
  const save = useEditor((s) => s.save);
  const savedAt = useEditor((s) => s.meta?.savedAt ?? 0);
  const name = useEditor((s) => s.meta?.name ?? '');
  const conflictAt = useEditor((s) => (s.save.kind === 'conflict' && s.save.reason === 'saved-elsewhere' ? (s.conflictMeta?.savedAt ?? null) : s.save.kind === 'conflict' ? s.localDraftAt : null));
  const now = useNow(save.kind === 'offline');
  const v = view(save, { savedAt, name, now, conflictAt });
  const [details, setDetails] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);

  // one flash when the state becomes "Saved"; one announcement per change of state kind
  const prevKind = useRef(save.kind);
  const [flash, setFlash] = useState(0);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (prevKind.current === save.kind) return;
    const from = prevKind.current;
    prevKind.current = save.kind;
    if (save.kind === 'saved' && from === 'saving') setFlash((n) => n + 1);
    setAnnounce(v.line1);
    if (save.kind !== 'failed') setDetails(false);
    // v.line1 is derived from save.kind, so the kind is the only dependency
  }, [save.kind]);

  const onClick = () => {
    if (v.click === 'retry') void useEditor.getState().retryNow();
    else if (v.click === 'details') setDetails((d) => !d);
    else if (v.click === 'resolve') onResolve();
  };

  const body = iconOnly ? (
    <span className="flex size-4 items-center justify-center">{v.icon}</span>
  ) : (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="flex size-4 flex-none items-center justify-center">{v.icon}</span>
      <span className="flex min-w-0 flex-col text-left" key={`${save.kind}-${flash}`} style={{ animation: 'cc-fade-in var(--cc-dur-2) var(--cc-ease-out)' }}>
        <span className={`truncate text-xs font-medium leading-4 ${v.tone === 'warn' ? 'text-warn-fg' : v.tone === 'crit' ? 'text-crit-fg' : 'text-fg-1'} ${flash && save.kind === 'saved' ? 'cc-flash' : ''}`}>{v.line1}</span>
        <span className="num truncate text-2xs leading-[0.8125rem] text-fg-3">{v.line2}</span>
      </span>
    </span>
  );

  const width = iconOnly ? 'w-7 justify-center' : compact ? 'w-[8.5rem]' : 'w-[11rem]';
  return (
    <>
      <Tip content={v.tip} placement="bottom">
        {v.click ? (
          <button
            ref={ref}
            type="button"
            className={`flex h-8 ${width} flex-none items-center rounded-[var(--cc-radius-md)] px-1.5 transition-colors dur-1 hover:bg-surface-2`}
            aria-label={`${v.line1}, ${v.line2}. ${v.tip}`}
            aria-haspopup={v.click === 'details' ? 'dialog' : undefined}
            aria-expanded={v.click === 'details' ? details : undefined}
            onClick={onClick}
          >
            {body}
          </button>
        ) : (
          <span className={`flex h-8 ${width} flex-none items-center px-1.5`} tabIndex={0} role="status" aria-label={`${v.line1}, ${v.line2}`}>
            {body}
          </span>
        )}
      </Tip>
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
      <Popover open={details && save.kind === 'failed'} onClose={() => setDetails(false)} anchor={ref} placement="bottom-start" width="20rem" role="dialog" label={t('Could not save')}>
        <div className="flex flex-col gap-2.5 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-fg-1">
            <Unplug className="size-4 text-crit-fg" aria-hidden />
            {t('Could not save')}
          </div>
          <p className="text-xs text-fg-2">{t('The draft is safe in this browser. Nothing is lost.')}</p>
          <code className="num block max-h-24 overflow-auto whitespace-pre-wrap break-words rounded-[var(--cc-radius-sm)] bg-bg-2 px-2 py-1.5 text-2xs text-fg-2">{save.kind === 'failed' ? save.message : ''}</code>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setDetails(false);
                if (lastAction === 'save') onRetrySave();
                else void useEditor.getState().retryNow();
              }}
            >
              {t('Try again')}
            </Button>
          </div>
        </div>
      </Popover>
    </>
  );
}
