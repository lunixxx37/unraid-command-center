// Inline bars above the canvas (spec §11.4, §11.5). Never modal; the canvas stays usable.
// - Saved elsewhere: "‘<name>’ was saved elsewhere at <time>. · Keep my draft · Load the saved version ·
//   Save mine as a copy"
// - Local draft ahead: "A draft from this browser (<time>) differs from the stored one. · Use this draft ·
//   Use stored draft"
// - Version preview: "Preview of the version from <time> · Restore · Close" (Esc closes, EditorPage)

import { forwardRef, useState } from 'react';
import { Eye, GitCompare, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { t } from '@/i18n';
import { timeShort } from '@/lib/format';
import { useEditor } from '../store';
import { versionTime } from '../HistoryPopover';

type Choice = 'keep-mine' | 'load-saved' | 'save-copy' | 'use-local' | 'use-stored';

function Bar({ tone, icon, children, actions, label }: { tone: 'warn' | 'info'; icon: React.ReactNode; children: React.ReactNode; actions: React.ReactNode; label: string }) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={-1}
      className={`flex min-h-9 flex-none flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-1.5 text-xs outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--cc-accent)] ${tone === 'warn' ? 'border-warn-line bg-warn-bg text-fg-1' : 'border-info-line bg-info-bg text-fg-1'}`}
      style={{ animation: 'cc-fade-in var(--cc-dur-2) var(--cc-ease-out)' }}
    >
      <span className={`flex-none ${tone === 'warn' ? 'text-warn-fg' : 'text-info-fg'}`}>{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="flex flex-none flex-wrap items-center gap-1.5">{actions}</span>
    </div>
  );
}

/** §11.5 conflict bars. The ref receives the bar element (focused by the save state's "resolve"). */
export const ConflictBars = forwardRef<HTMLDivElement>(function ConflictBars(_props, ref) {
  const save = useEditor((s) => s.save);
  const name = useEditor((s) => s.meta?.name ?? '');
  const conflictAt = useEditor((s) => s.conflictMeta?.savedAt ?? null);
  const localAt = useEditor((s) => s.localDraftAt);
  const [busy, setBusy] = useState<Choice | null>(null);
  if (save.kind !== 'conflict') return null;

  const run = async (c: Choice) => {
    setBusy(c);
    try {
      await useEditor.getState().resolveConflict(c);
    } finally {
      setBusy(null);
    }
  };
  const btn = (c: Choice, label: string, variant: 'primary' | 'secondary' | 'tertiary' = 'secondary') => (
    <Button size="sm" variant={variant} disabled={!!busy} aria-busy={busy === c || undefined} onClick={() => void run(c)}>
      {label}
    </Button>
  );

  return (
    <div ref={ref} tabIndex={-1} className="outline-none">
      {save.reason === 'saved-elsewhere' ? (
        <Bar
          tone="warn"
          label={t('Changed elsewhere')}
          icon={<GitCompare className="size-4" aria-hidden />}
          actions={
            <>
              {btn('keep-mine', t('Keep my draft'), 'primary')}
              {btn('load-saved', t('Load the saved version'))}
              {btn('save-copy', t('Save mine as a copy'), 'tertiary')}
            </>
          }
        >
          {t('‘{name}’ was saved elsewhere at {time}.', { name, time: timeShort(conflictAt ?? save.at) })}{' '}
          <span className="text-fg-3">{t('Keep my draft: my next save replaces it. Load the saved version: my draft is discarded (undoable).')}</span>
        </Bar>
      ) : (
        <Bar
          tone="warn"
          label={t('Draft conflict')}
          icon={<GitCompare className="size-4" aria-hidden />}
          actions={
            <>
              {btn('use-local', t('Use this draft'), 'primary')}
              {btn('use-stored', t('Use stored draft'))}
            </>
          }
        >
          {t('A draft from this browser ({time}) differs from the stored one.', { time: timeShort(localAt ?? save.at) })}
        </Bar>
      )}
    </div>
  );
});

/** Banner of a previewed saved version (§11.4). */
export function VersionPreviewBar() {
  const vp = useEditor((s) => s.versionPreview);
  if (!vp) return null;
  return (
    <Bar
      tone="info"
      label={t('Version preview')}
      icon={<Eye className="size-4" aria-hidden />}
      actions={
        <>
          <Button size="sm" variant="primary" onClick={() => useEditor.getState().loadVersionAsDraft(vp.doc, vp.savedAt)}>
            {t('Restore')}
          </Button>
          <Button size="sm" variant="tertiary" onClick={() => useEditor.getState().closeVersionPreview()}>
            <X aria-hidden />
            {t('Close')}
            <span className="num text-2xs text-fg-3">Esc</span>
          </Button>
        </>
      }
    >
      {t('Preview of the version from {time}', { time: versionTime(vp.savedAt) })}
      <span className="text-fg-3"> · {t('Read-only. Restore loads it as the draft; nothing is overwritten until Save.')}</span>
    </Bar>
  );
}
