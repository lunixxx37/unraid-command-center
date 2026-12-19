// "⋯" menu of the editor toolbar (spec §5.2): Duplicate dashboard · Export JSON · Reset to template ·
// Clear all widgets · Keyboard shortcuts · Delete dashboard …  Compact toolbars add the controls they had to
// drop (passed in as `extra`). Undoable document changes run as one undo step with an Undo toast; only Delete
// asks first (it removes the dashboard for everybody, §3.3).

import { useEffect, useRef, useState } from 'react';
import { useToolbarState } from './actions';
import { useNavigate } from 'react-router';
import { Copy, Download, Ellipsis, Eraser, Keyboard, RotateCcw, Trash2 } from 'lucide-react';
import { ConfirmDialog, Menu, toast, type MenuEntry } from '@/components/ui';
import { t, tn } from '@/i18n';
import { useEditor } from '../store';
import { removeMirror } from '../mirror';
import { dashboardsClient } from '../../client';
import { countWidgets } from '../../model/traverse';
import { buildFromTemplate, isTemplateId, templateDisplayName } from '../../templates';
import type { DashboardDoc } from '../../model/types';
import { allUrl, deleteWithUndo, duplicateWithToast } from '../../manage/actions';
import { exportDashboard } from '../../manage/export';
import { ToolbarIconButton } from './ToolbarButton';

/** Remove every widget and group; sections stay. Custom device layouts stay custom (and empty). */
export function clearAllWidgets(doc: DashboardDoc): DashboardDoc {
  if (!countWidgets(doc) && doc.sections.every((s) => !s.items.length)) return doc;
  return {
    ...doc,
    sections: doc.sections.map((s) => (s.items.length ? { ...s, items: [] } : s)),
    layouts: { desktop: {}, tablet: doc.layouts.tablet ? {} : null, mobile: doc.layouts.mobile ? {} : null },
  };
}

function undoToast(title: string, detail?: string) {
  const after = useEditor.getState().doc;
  toast({
    tone: 'info',
    title,
    detail,
    duration: 10_000,
    action: {
      label: t('Undo'),
      onClick: () => {
        if (useEditor.getState().doc === after) useEditor.getState().undo();
      },
    },
  });
}

export function MoreMenu({ extra = [] }: { extra?: MenuEntry[] }) {
  const nav = useNavigate();
  const meta = useEditor((s) => s.meta);
  const doc = useEditor((s) => s.doc);
  const dirty = useEditor((s) => s.dirty);
  const [open, setOpen] = useState(false);
  const [del, setDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [versions, setVersions] = useState<number | null>(null);
  const ref = useRef<HTMLButtonElement>(null);

  // the delete dialog names the number of saved versions that go with the dashboard
  useEffect(() => {
    if (!del || !meta) return;
    const ac = new AbortController();
    setVersions(null);
    dashboardsClient
      .versions(meta.id, ac.signal)
      .then((r) => setVersions(r.items.length))
      .catch(() => undefined);
    return () => ac.abort();
  }, [del, meta]);

  if (!meta || !doc) return null;
  const template = meta.template && isTemplateId(meta.template) ? meta.template : null;
  const widgets = countWidgets(doc);

  const items: MenuEntry[] = [
    ...extra,
    ...(extra.length ? [{ kind: 'separator', id: 'sx' } as MenuEntry] : []),
    { id: 'dup', label: t('Duplicate dashboard'), icon: <Copy />, onSelect: () => void duplicateWithToast(nav, meta.id) },
    {
      id: 'export',
      label: t('Export JSON'),
      icon: <Download />,
      onSelect: () => void exportDashboard({ id: meta.id, name: meta.name, hasDraft: dirty || meta.hasDraft }, useEditor.getState().saved),
    },
    { kind: 'separator', id: 's1' },
    {
      id: 'reset',
      label: t('Reset to template'),
      icon: <RotateCcw />,
      disabled: !template,
      hint: template ? undefined : t('no template'),
      onSelect: () => {
        if (!template) return;
        const fresh = buildFromTemplate(template);
        useEditor.getState().apply(t('Reset to template'), () => fresh, { select: [] });
        undoToast(t('Template ‘{name}’ restored as a draft', { name: templateDisplayName(template) }), t('The saved version stays as it is until Save.'));
      },
    },
    {
      id: 'clear',
      label: t('Clear all widgets'),
      icon: <Eraser />,
      disabled: widgets === 0,
      onSelect: () => {
        useEditor.getState().apply(t('Clear all widgets'), clearAllWidgets, { select: [] });
        undoToast(tn(widgets, 'Removed {n} widget', 'Removed {n} widgets'));
      },
    },
    { kind: 'separator', id: 's2' },
    { id: 'keys', label: t('Keyboard shortcuts'), icon: <Keyboard />, hint: '?', onSelect: () => useToolbarState.getState().set({ shortcutsOpen: true }) },
    { kind: 'separator', id: 's3' },
    { id: 'delete', label: t('Delete dashboard …'), icon: <Trash2 />, tone: 'danger', onSelect: () => setDel(true) },
  ];

  const confirmDelete = async () => {
    setDeleting(true);
    const { id, name } = meta;
    const ok = await deleteWithUndo(id, name);
    setDeleting(false);
    if (!ok) return;
    setDel(false);
    // the dashboard is gone: leaving must neither ask nor store its draft
    const s = useEditor.getState();
    useEditor.setState({ dirty: false, unstored: false, meta: s.meta ? { ...s.meta, hasDraft: false } : s.meta });
    const user = s.userId;
    useEditor.getState().close();
    removeMirror(user, id);
    nav(allUrl());
  };

  return (
    <>
      <ToolbarIconButton ref={ref} label={t('More')} haspopup="menu" expanded={open} onClick={() => setOpen((o) => !o)}>
        <Ellipsis aria-hidden />
      </ToolbarIconButton>
      <Menu open={open} onClose={() => setOpen(false)} anchor={ref} items={items} label={t('More')} placement="bottom-end" width="14rem" />
      <ConfirmDialog
        open={del}
        onClose={() => !deleting && setDel(false)}
        onConfirm={() => void confirmDelete()}
        title={t('Delete dashboard ‘{name}’?', { name: meta.name })}
        actionLabel={t('Delete')}
        busy={deleting}
        facts={[
          [t('Widgets'), String(widgets)],
          [t('Saved versions'), versions === null ? '…' : String(versions)],
          ...(dirty || meta.hasDraft ? ([[t('Draft'), t('Unsaved changes')]] as [string, string][]) : []),
        ]}
      >
        <p>{versions === null ? t('The dashboard, its draft and its saved versions are removed.') : tn(versions, 'The dashboard, its draft and its {n} saved version are removed.', 'The dashboard, its draft and its {n} saved versions are removed.')}</p>
      </ConfirmDialog>
    </>
  );
}
