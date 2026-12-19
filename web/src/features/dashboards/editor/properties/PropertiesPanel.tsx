// Properties panel (spec §5.6): always describes the current selection and never opens a dialog.
//   nothing selected, Build mode  → Dashboard panel (name, default, layout shortcuts, counts, → Design mode)
//   Design mode                   → dashboard design: Theme · Style · Layout · Background (§8.4–8.7)
//   one widget                    → header · frame strip · General / Appearance / Data / Visualization · source
//   several items                 → shared settings with "Mixed", Arrange (§5.6.6)
//   a section / a group           → §5.5
// Prop-less: reads the editor store. The host (EditorPage) provides the surrounding <aside aria-label="Properties">
// with its width, surface and hairline; this component fills it as a full-height column.
import { useMemo, type KeyboardEvent } from 'react';
import { History } from 'lucide-react';
import { Button, Skeleton } from '@/components/ui';
import { time } from '@/lib/format';
import { t } from '@/i18n';
import { useEditor } from '../store';
import { findItem, type FoundItem } from '../../model/traverse';
import type { GroupItem, SectionItem, WidgetItem } from '../../model/types';
import { DashboardPanel } from './DashboardPanel';
import { DesignPanel } from './design/DesignPanel';
import { GroupPanel, SectionPanel } from './SectionPanel';
import { MultiPanel, WidgetPanel } from './WidgetPanel';
import { PanelHeader } from './parts';
import { PROPERTIES_PANEL_ID } from './shared';
import { focusCanvas, focusSelection } from '../canvas/keyboard';

export function PropertiesPanel() {
  const doc = useEditor((s) => s.doc);
  const mode = useEditor((s) => s.mode);
  const selection = useEditor((s) => s.selection);
  const versionPreview = useEditor((s) => s.versionPreview);
  const loading = useEditor((s) => s.loading);

  const found = useMemo(() => (doc ? selection.items.map((id) => findItem(doc, id)).filter((f): f is FoundItem => !!f) : []), [doc, selection.items]);

  // Esc inside a field returns to the widget on the canvas (§5.4.4, §5.7 rule 1); controls that use Esc
  // themselves (popovers, a value being typed) stop it before it gets here.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable)) return;
    if (focusSelection() || focusCanvas()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  let body: React.ReactNode;
  if (!doc) {
    body = loading ? <LoadingPanel /> : null;
  } else if (versionPreview) {
    body = <VersionPreviewPanel savedAt={versionPreview.savedAt} />;
  } else if (mode === 'design') {
    body = <DesignPanel doc={doc} />;
  } else if (found.length === 1) {
    const f = found[0];
    body = f.item.kind === 'group' ? (
      <GroupPanel key={f.item.id} found={f as FoundItem & { item: GroupItem }} design={doc.design} />
    ) : (
      <WidgetPanel key={f.item.id} found={f as FoundItem & { item: WidgetItem }} design={doc.design} />
    );
  } else if (found.length > 1) {
    body = <MultiPanel items={found.map((f) => f.item as SectionItem)} inherited={found.map((f) => f.group?.appearance)} design={doc.design} />;
  } else if (selection.section && doc.sections.some((s) => s.id === selection.section)) {
    const index = doc.sections.findIndex((s) => s.id === selection.section);
    body = <SectionPanel key={selection.section} section={doc.sections[index]} index={index} count={doc.sections.length} design={doc.design} />;
  } else {
    body = <DashboardPanel doc={doc} />;
  }

  return (
    <div id={PROPERTIES_PANEL_ID} tabIndex={-1} className="flex h-full min-h-0 w-full flex-col bg-surface-1 text-fg-1 outline-none" onKeyDown={onKeyDown}>
      {body}
    </div>
  );
}

function LoadingPanel() {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy="true">
      <Skeleton className="h-8 w-2/3" />
      <Skeleton lines={4} />
    </div>
  );
}

function VersionPreviewPanel({ savedAt }: { savedAt: number }) {
  return (
    <>
      <PanelHeader icon={<History />} tone="neutral" title={t('Saved version')} sub={t('Preview of the version from {time}', { time: time(savedAt) })} />
      <div className="flex flex-col gap-3 px-4 py-4 text-xs text-fg-2">
        <p>{t('A saved version is shown read-only. Restore it to edit it as the draft.')}</p>
        <div>
          <Button size="sm" onClick={() => useEditor.getState().closeVersionPreview()}>
            {t('Back to the draft')}
          </Button>
        </div>
      </div>
    </>
  );
}
