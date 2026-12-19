// Leave-page guard dialog of the editor (spec §11.5, §15): three buttons – Save and leave (primary) ·
// Leave, keep draft (secondary) · Cancel (focus). The decision logic is the store's useLeaveGuard(); this
// component only renders it. Mount it once inside the editor (EditorPage does).

import { t } from '@/i18n';
import { ConfirmDialog } from '@/components/ui';
import { useLeaveGuard, type LeaveGuard } from './useLeaveGuard';

/** Renders the dialog for a guard (useful when the caller already holds the guard). */
export function LeaveDialogView({ guard }: { guard: LeaveGuard }) {
  return (
    <ConfirmDialog
      open={guard.blocked}
      onClose={guard.cancel}
      onConfirm={() => void guard.saveAndLeave()}
      title={t('Leave with unsaved changes?')}
      actionLabel={guard.saving ? t('Saving…') : t('Save and leave')}
      danger={false}
      busy={guard.saving}
      secondary={{ label: t('Leave, keep draft'), onClick: guard.leaveKeepDraft }}
    >
      <p>{t('The draft is kept and can be continued later. Viewers keep seeing the saved version.')}</p>
    </ConfirmDialog>
  );
}

/** The editor's leave guard plus its dialog. */
export function LeaveDialog() {
  const guard = useLeaveGuard();
  return <LeaveDialogView guard={guard} />;
}
