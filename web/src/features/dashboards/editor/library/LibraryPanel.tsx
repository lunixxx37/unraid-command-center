// The complete left panel of the editor (spec §5.1, §5.3, §8.1): Build mode shows the tabs Widgets · Outline,
// Design mode shows the theme presets. Mount it inside the editor's <aside aria-label="…"> (the aside, its width,
// collapsing with L and the overlay / sheet forms belong to the editor page).

import { Layers, Plus } from 'lucide-react';
import { t } from '@/i18n';
import { Tabs } from '@/components/ui';
import { useEditor } from '../store';
import { useLibraryPanel, type LibraryTab } from './panelState';
import { WidgetLibrary } from './WidgetLibrary';
import { Outline } from './Outline';
import { ThemePresetsPanel } from './ThemePresetsPanel';
import './library.css';

export function LibraryPanel() {
  const mode = useEditor((s) => s.mode);
  const tab = useLibraryPanel((s) => s.tab);
  const setTab = useLibraryPanel((s) => s.setTab);
  if (mode === 'design') return <ThemePresetsPanel />;
  return (
    <div className="cd-lpanel">
      <Tabs<LibraryTab>
        className="cd-lib-tabs"
        value={tab}
        onChange={setTab}
        tabs={[
          {
            value: 'widgets',
            label: (
              <>
                <Plus className="size-3.5" aria-hidden />
                {t('Widgets')}
              </>
            ),
          },
          {
            value: 'outline',
            label: (
              <>
                <Layers className="size-3.5" aria-hidden />
                {t('Outline')}
              </>
            ),
          },
        ]}
      />
      <div className="cd-lpanel-body" role="tabpanel" aria-label={tab === 'widgets' ? t('Widgets') : t('Outline')}>
        {tab === 'widgets' ? <WidgetLibrary /> : <Outline />}
      </div>
    </div>
  );
}
