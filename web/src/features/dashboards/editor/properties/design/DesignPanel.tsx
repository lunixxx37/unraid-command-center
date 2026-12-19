// Design mode panel (spec §8): the dashboard design in four tabs Theme · Style · Layout · Background.
// Every change is live and undoable; the open tab and the scroll position are remembered.
import { useId, useState } from 'react';
import { Palette } from 'lucide-react';
import { t } from '@/i18n';
import { useEditor } from '../../store';
import { isPresetEdited } from '../../../model/presets';
import type { DashboardDoc } from '../../../model/types';
import { PanelTabs } from '../controls';
import { PanelBody, PanelHeader } from '../parts';
import { panelMemory } from '../shared';
import { BackgroundTab } from './BackgroundTab';
import { LayoutTab } from './LayoutTab';
import { StyleTab } from './StyleTab';
import { ThemeTab, presetDisplayName } from './ThemeTab';

type DesignTab = 'theme' | 'style' | 'layout' | 'background';
const TABS: { value: DesignTab; label: string }[] = [
  { value: 'theme', label: 'Theme' },
  { value: 'style', label: 'Style' },
  { value: 'layout', label: 'Layout' },
  { value: 'background', label: 'Background' },
];

export function DesignPanel({ doc }: { doc: DashboardDoc }) {
  const custom = useEditor((s) => s.customPresets);
  const idBase = useId();
  const mem = panelMemory('design');
  const [tab, setTabState] = useState<DesignTab>((TABS.some((x) => x.value === mem.tab) ? mem.tab : 'theme') as DesignTab);
  const setTab = (v: DesignTab) => {
    mem.tab = v;
    setTabState(v);
  };
  const design = doc.design;
  const edited = isPresetEdited(design, custom);
  const memoryKey = `design:${tab}`;

  return (
    <>
      <PanelHeader icon={<Palette />} title={t('Design')} sub={`${presetDisplayName(design.preset, custom)}${edited ? ` · ${t('edited')}` : ''}`} />
      <div className="flex-none border-b border-line-1 px-4 py-2.5">
        <PanelTabs idBase={idBase} label={t('Dashboard design')} value={tab} tabs={TABS.map((x) => ({ value: x.value, label: t(x.label) }))} onChange={setTab} />
      </div>
      <PanelBody key={tab} memoryKey={memoryKey} id={`${idBase}-panel`} labelledBy={`${idBase}-tab-${tab}`}>
        {tab === 'theme' && <ThemeTab design={design} memoryKey={memoryKey} />}
        {tab === 'style' && <StyleTab design={design} memoryKey={memoryKey} />}
        {tab === 'layout' && <LayoutTab doc={doc} memoryKey={memoryKey} />}
        {tab === 'background' && <BackgroundTab design={design} memoryKey={memoryKey} />}
      </PanelBody>
    </>
  );
}
