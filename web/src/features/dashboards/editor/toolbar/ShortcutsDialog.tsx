// "Keyboard shortcuts" of the editor ('?' and the ⋯ menu): the editor key table of §5.7 in the app's Dialog. In the
// editor '?' opens this dialog instead of the app-wide help, whose single-key shortcuts the editor swallows.

import { Dialog, Kbd } from '@/components/ui';
import { t } from '@/i18n';
import { EDITOR_KEY_HELP } from '../keyboard';

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={t('Keyboard shortcuts · Dashboard editor')} width="36rem">
      <div className="grid gap-5 sm:grid-cols-2">
        {EDITOR_KEY_HELP.map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h3 className="label-micro mb-2">{t(group.title)}</h3>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5">
              {group.rows.map((r) => (
                <div key={r.label} className="contents">
                  <dt className="flex flex-wrap gap-1">
                    {r.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dt>
                  <dd className="text-xs text-fg-2">{t(r.label)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
