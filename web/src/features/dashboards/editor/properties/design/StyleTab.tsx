// Design › Style (spec §8.5): radius, shadow intensity, border width, widget and outer spacing, widget padding,
// font, numbers, size scale, title style, value size and header density, plus the widget surface (opacity of every
// widget surface and frosted glass, §5.6.4). Modified dots compare with the preset the design is based on; a click
// resets that one value. Sliders coalesce into one undo step per drag.
import { FontSelect, Slider } from '@/components/ui';
import { t } from '@/i18n';
import { usePrefs } from '@/lib/prefs';
import { useEditor } from '../../store';
import { deepEqual } from '../../history';
import { OPTIONAL_STYLE_DEFAULTS, presetStyle, type PresetStyle } from '../../../model/presets';
import { PADDING_PX } from '../../../model/theme';
import { SIZE_SCALES } from '../../../model/defaults';
import type { Design, FontId } from '../../../model/types';
import { Note, SegField, segFits } from '../controls';
import { Row, Section } from '../parts';

const SHADOW_NAMES = ['None', 'Subtle', 'Soft', 'Raised'];
const FONT_CHOICES: FontId[] = ['geist', 'geist-mono', 'system-ui', 'system-serif'];

/** Surface values are optional in a design; absent means the default (opacity 100 %, glass off). */
type SurfaceKey = keyof typeof OPTIONAL_STYLE_DEFAULTS;
const SURFACE_DEFAULT: Record<SurfaceKey, number> = OPTIONAL_STYLE_DEFAULTS;
/** Below this dashboard opacity a background image starts to compete with the widget content. */
const LEGIBILITY_OPACITY = 60;

export function StyleTab({ design, memoryKey }: { design: Design; memoryKey: string }) {
  const custom = useEditor((s) => s.customPresets);
  const preset = presetStyle(design.preset, custom);
  const st = useEditor.getState;

  const set = <K extends keyof Design>(k: K, v: Design[K], name: string, continuous = false) => st().updateDesign({ [k]: v } as Partial<Design>, { name, coalesceKey: continuous ? `style:${String(k)}` : undefined });
  const mod = (k: keyof PresetStyle) => !!preset && !deepEqual(design[k], preset[k]);
  const reset = (k: keyof PresetStyle) => preset && st().updateDesign({ [k]: preset[k] } as Partial<Design>, { name: t('Reset to preset') });
  const row = (k: keyof PresetStyle) => ({ modified: mod(k), onReset: () => reset(k) });
  // widget surface: compared and written with the defaults filled in, so an absent key equals 100 % / Off and the
  // default value is stored as an absent key (built-in presets do not define these keys)
  const surface = (k: SurfaceKey, from: Partial<Pick<Design, SurfaceKey>> | undefined = design) => {
    const v = from?.[k];
    return typeof v === 'number' && Number.isFinite(v) ? v : SURFACE_DEFAULT[k];
  };
  const surfaceRow = (k: SurfaceKey) => ({
    modified: !!preset && surface(k) !== surface(k, preset),
    onReset: () => {
      if (!preset) return;
      const v = surface(k, preset);
      st().updateDesign({ [k]: v === SURFACE_DEFAULT[k] ? undefined : v } as Partial<Design>, { name: t('Reset to preset') });
    },
  });
  const setSurface = (k: SurfaceKey, v: number, name: string) => set(k, v === SURFACE_DEFAULT[k] ? undefined : v, name, true);
  const opacity = surface('surfaceOpacity');
  const glass = surface('glass');
  const appGlassOff = usePrefs((s) => !s.glass);

  const scaleIndex = Math.max(0, SIZE_SCALES.findIndex((s) => Math.abs(s - design.sizeScale) < 0.001));
  const pct = (s: number) => `${Math.round(s * 1000) / 10} %`;
  const paddingLabels = [t('Compact'), t('Comfortable'), t('Spacious')];
  const titleLabels = [t('Micro label'), t('Sentence case')];
  const numberLabels = [t('Sans tabular'), t('Mono')];

  return (
    <>
      <Section memoryKey={memoryKey} title={t('Shape')}>
        <Row label={t('Corner radius')} {...row('radius')} help={t('Tiles and chips follow proportionally.')}>
          {(lid) => <Slider labelledBy={lid} label={t('Corner radius')} className="w-full" min={0} max={24} step={1} unit="px" ticks={preset ? [preset.radius] : undefined} value={design.radius} onChange={(v) => set('radius', v, t('Change corner radius'), true)} />}
        </Row>
        <Row label={t('Shadow')} {...row('shadow')}>
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Shadow intensity')}
              className="w-full"
              min={0}
              max={3}
              step={1}
              ticks={[0, 1, 2, 3]}
              valueWidth={8}
              format={(v) => t(SHADOW_NAMES[v] ?? '')}
              value={design.shadow}
              onChange={(v) => set('shadow', v as Design['shadow'], t('Change shadow intensity'), true)}
            />
          )}
        </Row>
        <Row label={t('Border width')} {...row('borderWidth')}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={String(design.borderWidth)}
              options={[0, 1, 2].map((n) => ({ value: String(n), label: t('{n} px', { n }) }))}
              onChange={(v) => set('borderWidth', Number(v) as Design['borderWidth'], t('Change border width'))}
            />
          )}
        </Row>
      </Section>
      <Section memoryKey={memoryKey} title={t('Widget surface')}>
        <Row label={t('Widget opacity')} {...surfaceRow('surfaceOpacity')} help={t('Applies to every widget surface; content is never dimmed. A widget’s own opacity wins.')}>
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Widget opacity')}
              className="w-full"
              min={20}
              max={100}
              step={5}
              unit="%"
              ticks={[100]}
              value={opacity}
              onChange={(v) => setSurface('surfaceOpacity', v, t('Change widget opacity'))}
            />
          )}
        </Row>
        <Row label={t('Frosted glass')} {...surfaceRow('glass')} help={t('Blurs what lies behind see-through widgets, e.g. a background image. Costs GPU time on slow wall displays.')}>
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Frosted glass')}
              className="w-full"
              min={0}
              max={24}
              step={2}
              valueWidth={6}
              format={(v) => (v === 0 ? t('Off') : t('{n} px', { n: v }))}
              value={glass}
              onChange={(v) => setSurface('glass', v, t('Change frosted glass'))}
            />
          )}
        </Row>
        {appGlassOff && (opacity < 100 || glass > 0) && <Note tone="warn">{t('“Reduce transparency” is on in Settings › Appearance, so surfaces stay opaque on this device.')}</Note>}
        {glass > 0 && opacity >= 100 && <Note>{t('Glass shows only on widgets below 100 % opacity.')}</Note>}
        {design.background.kind === 'image' && opacity < LEGIBILITY_OPACITY && <Note tone={glass > 0 ? 'info' : 'warn'}>{t('Low opacity over a busy image can hurt legibility; frosted glass helps.')}</Note>}
      </Section>
      <Section memoryKey={memoryKey} title={t('Spacing')}>
        <Row label={t('Widget spacing')} {...row('gap')} help={t('Gap between widgets.')}>
          {(lid) => <Slider labelledBy={lid} label={t('Widget spacing')} className="w-full" min={0} max={32} step={4} unit="px" ticks={preset ? [preset.gap] : undefined} value={design.gap} onChange={(v) => set('gap', v, t('Change widget spacing'), true)} />}
        </Row>
        <Row label={t('Outer spacing')} {...row('outer')} help={t('Padding around the sheet.')}>
          {(lid) => <Slider labelledBy={lid} label={t('Outer spacing')} className="w-full" min={0} max={48} step={4} unit="px" ticks={preset ? [preset.outer] : undefined} value={design.outer} onChange={(v) => set('outer', v, t('Change outer spacing'), true)} />}
        </Row>
        <Row label={t('Widget padding')} {...row('padding')} stacked={!segFits(paddingLabels)} help={t('{n} px inside every widget.', { n: PADDING_PX[design.padding] })}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.padding}
              options={[
                { value: 'compact', label: paddingLabels[0] },
                { value: 'comfortable', label: paddingLabels[1] },
                { value: 'spacious', label: paddingLabels[2] },
              ]}
              onChange={(v) => set('padding', v, t('Change widget padding'))}
            />
          )}
        </Row>
      </Section>
      <Section memoryKey={memoryKey} title={t('Typography')}>
        <Row label={t('Font')} {...row('font')}>
          {(lid) => <FontSelect labelledBy={lid} label={t('Font')} className="w-full" choices={FONT_CHOICES} value={FONT_CHOICES.includes(design.font) ? design.font : 'geist'} onChange={(f) => set('font', f, t('Change font'))} />}
        </Row>
        <Row label={t('Numbers')} {...row('numbers')} stacked={!segFits(numberLabels)}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.numbers}
              options={[
                { value: 'sans', label: numberLabels[0] },
                { value: 'mono', label: numberLabels[1] },
              ]}
              onChange={(v) => set('numbers', v, t('Change number style'))}
            />
          )}
        </Row>
        <Row
          label={t('Size scale')}
          {...row('sizeScale')}
          help={
            <>
              <span className="block font-medium text-fg-2">{t('Applies in presentation mode')}</span>
              {t('Scales everything in the dashboard, like browser zoom for this dashboard only.')}
            </>
          }
        >
          {(lid) => (
            <Slider
              labelledBy={lid}
              label={t('Size scale')}
              className="w-full"
              min={0}
              max={SIZE_SCALES.length - 1}
              step={1}
              ticks={SIZE_SCALES.map((_, i) => i)}
              valueWidth={8}
              format={(i) => pct(SIZE_SCALES[i] ?? 1)}
              value={scaleIndex}
              onChange={(i) => set('sizeScale', SIZE_SCALES[i] ?? 1, t('Change size scale'), true)}
            />
          )}
        </Row>
        <Row label={t('Title style')} {...row('titleStyle')} stacked={!segFits(titleLabels)}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.titleStyle}
              options={[
                { value: 'micro', label: titleLabels[0] },
                { value: 'sentence', label: titleLabels[1] },
              ]}
              onChange={(v) => set('titleStyle', v, t('Change title style'))}
            />
          )}
        </Row>
        <Row label={t('Value size')} {...row('valueSize')} help={t('Default size of key figures.')}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.valueSize}
              options={[
                { value: 'S', label: 'S' },
                { value: 'M', label: 'M' },
                { value: 'L', label: 'L' },
              ]}
              onChange={(v) => set('valueSize', v, t('Change value size'))}
            />
          )}
        </Row>
        <Row label={t('Header')} {...row('headerDensity')} stacked={!segFits([t('Normal (40 px)'), t('Compact (32 px)')])} help={t('Height of the widget headers.')}>
          {(lid) => (
            <SegField
              labelledBy={lid}
              value={design.headerDensity}
              options={[
                { value: 'normal', label: t('Normal (40 px)') },
                { value: 'compact', label: t('Compact (32 px)') },
              ]}
              onChange={(v) => set('headerDensity', v, t('Change header density'))}
            />
          )}
        </Row>
      </Section>
    </>
  );
}
