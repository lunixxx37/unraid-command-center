// Design › Theme (spec §8.4, §8.2): the preset the design is based on ("· edited", "Reset style to preset"), the
// seven colour roles as colour fields with a palette strip, the contrast check (warns, never blocks) and the
// raster dots. Role colours are fixed, opaque colours; changing a role drops the pins derived from it.
import { useId } from 'react';
import { RotateCcw } from 'lucide-react';
import { ColorField, ContrastPill, Tip } from '@/components/ui';
import { t } from '@/i18n';
import { useEditor } from '../../store';
import { getPreset, isPresetEdited, presetCharacter, presetStyle } from '../../../model/presets';
import { contrastChecks, setRole } from '../../../model/theme';
import { COLOR_ROLES, formatHex, normalizeColor, parseColor } from '../../../model/color';
import type { ColorRole, Design } from '../../../model/types';
import { LinkButton, SwitchField } from '../controls';
import { Row, Section } from '../parts';
import { panelContrast, roleName, useRecentColors } from '../shared';

const ROLE_HELP: Record<ColorRole, string> = {
  background: 'The sheet behind the widgets.',
  panel: 'Widget surfaces.',
  border: 'Hairlines and widget borders.',
  text: 'Primary text; secondary text is derived.',
  primary: 'Live mark, main series, bars, selection.',
  secondary: 'Second series (upload, write).',
  accent: 'Section markers, group brackets, header marks.',
};

const CHECK_LABEL: Record<string, string> = {
  'text-panel': 'Text on Panel',
  'text-background': 'Text on Background',
  'primary-panel': 'Primary on Panel',
};

/** Display name of the preset a design is based on (built-in names stay English, §15). */
export function presetDisplayName(id: string, custom: readonly { id: string; name: string }[]): string {
  if (id.startsWith('custom:')) return custom.find((p) => p.id === id.slice(7))?.name ?? t('Own preset');
  return getPreset(id)?.name ?? id;
}

export function ThemeTab({ design, memoryKey }: { design: Design; memoryKey: string }) {
  const custom = useEditor((s) => s.customPresets);
  const dashboardId = useEditor((s) => s.id);
  const [recent, pushRecent] = useRecentColors(dashboardId);
  const idBase = useId();
  const st = useEditor.getState;
  const edited = isPresetEdited(design, custom);
  const preset = presetStyle(design.preset, custom);
  const checks = contrastChecks(design);

  const setRoleColor = (role: ColorRole, value: string | null) => {
    const p = value ? parseColor(value) : null;
    if (!p) return;
    const d = st().doc?.design ?? design;
    const next = setRole(d, role, formatHex({ ...p, a: 1 }));
    st().updateDesign({ roles: next.roles, pins: next.pins }, { coalesceKey: `role:${role}`, name: t('Change colour ‘{role}’', { role: roleName(role) }) });
  };

  return (
    <>
      <div className="flex flex-col gap-1 border-b border-line-1 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-fg-1">
            {presetDisplayName(design.preset, custom)}
            {edited && <span className="font-normal text-fg-3"> · {t('edited')}</span>}
          </span>
          {edited && (
            <LinkButton onClick={() => st().applyPreset(design.preset)}>
              <RotateCcw aria-hidden />
              {t('Reset style to preset')}
            </LinkButton>
          )}
        </div>
        {presetCharacter(design.preset) && <span className="text-2xs text-fg-3">{presetCharacter(design.preset)}</span>}
        {/* palette strip: the seven roles at a glance; a click opens that role's colour field */}
        <div className="mt-2 flex h-7 overflow-hidden rounded-[var(--cc-radius-md)]" style={{ boxShadow: 'inset 0 0 0 1px var(--cc-line-2)' }} role="group" aria-label={t('Colour roles')}>
          {COLOR_ROLES.map((r) => (
            <Tip key={r} content={`${roleName(r)} · ${design.roles[r].toUpperCase()}`}>
              <button
                type="button"
                aria-label={t('Edit {role}', { role: roleName(r) })}
                className="relative min-w-0 flex-1 transition-[flex-grow] dur-2 hover:flex-[1.6] focus-visible:flex-[1.6]"
                style={{ background: design.roles[r] }}
                onClick={() => document.getElementById(`${idBase}-${r}`)?.click()}
              />
            </Tip>
          ))}
        </div>
      </div>
      <Section memoryKey={memoryKey} title={t('Colour roles')}>
        {COLOR_ROLES.map((r) => {
          const modified = !!preset && normalizeColor(design.roles[r]) !== normalizeColor(preset.roles[r]);
          return (
            <Row key={r} label={roleName(r)} modified={modified} onReset={() => preset && setRoleColor(r, preset.roles[r])} help={t(ROLE_HELP[r])}>
              {() => (
                <ColorField
                  id={`${idBase}-${r}`}
                  label={roleName(r)}
                  className="w-full"
                  value={design.roles[r]}
                  allowReset={false}
                  swatches={[]}
                  recent={recent}
                  onRecent={pushRecent}
                  contrast={r === 'text' ? panelContrast(design, 'text') : r === 'primary' || r === 'secondary' || r === 'accent' ? panelContrast(design, 'marks') : undefined}
                  onChange={(c) => setRoleColor(r, c)}
                />
              )}
            </Row>
          );
        })}
      </Section>
      <Section memoryKey={memoryKey} title={t('Contrast check')}>
        {checks.map((c) => (
          <div key={c.id} className="flex min-h-[1.625rem] items-center justify-between gap-2">
            <span className="text-xs text-fg-2">{t(CHECK_LABEL[c.id] ?? c.label)}</span>
            <ContrastPill ratio={c.ratio} kind={c.min >= 4.5 ? 'text' : 'marks'} />
          </div>
        ))}
        <p className="text-2xs text-fg-3">{t('A warning never blocks. Status colours and hatching keep their meaning in every theme.')}</p>
      </Section>
      <Section memoryKey={memoryKey} title={t('Surface')}>
        <Row label={t('Raster dots')} modified={!!preset && preset.rasterDots !== design.rasterDots} onReset={() => preset && st().updateDesign({ rasterDots: preset.rasterDots }, { name: t('Reset raster dots') })} help={t('The measuring dot grid of the app on the sheet.')}>
          {(lid) => <SwitchField labelledBy={lid} checked={design.rasterDots} onChange={(v) => st().updateDesign({ rasterDots: v }, { name: v ? t('Show raster dots') : t('Hide raster dots') })} />}
        </Row>
      </Section>
    </>
  );
}
