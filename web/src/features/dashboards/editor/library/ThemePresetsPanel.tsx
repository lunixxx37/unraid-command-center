// Theme presets, left panel of Design mode (spec §8.1): seven built-in preset cards with miniatures in the
// presets' own colours, the active one outlined, "· edited" plus "Reset style to preset", the user's own presets
// below (removable) and "Save current style as my preset". Applying is one undo step; the store shows the
// "Preset ‘…’ applied · Undo" and "<n> widgets keep their own colours · Reset them" toasts.
// Prop-less: reads and drives the editor store; own presets are stored per user in the dashboard prefs.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { BookmarkPlus, Check } from 'lucide-react';
import { t } from '@/i18n';
import { Button, toast } from '@/components/ui';
import { dashboardsClient, errorMessage } from '../../client';
import { PRESETS, extractStyle, isPresetEdited, presetCharacter, presetStyle, type PresetStyle } from '../../model/presets';
import { LIMITS, type DashboardPrefs, type Design } from '../../model/types';
import { useEditor } from '../store';
import { PresetMiniature } from './PresetMiniature';
import { LiveRegion } from './LiveRegion';
import './library.css';

type CustomPreset = DashboardPrefs['customPresets'][number];

/** Server limit of own presets per user (server/src/dashboards/limits.ts). */
const MAX_CUSTOM_PRESETS = 20;

/** Id of an own preset: 16 random hex characters (crypto.getRandomValues, works over plain HTTP). */
function newPresetId(): string {
  const b = new Uint8Array(8);
  globalThis.crypto.getRandomValues(b);
  return `p${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Store the user's own presets (read-modify-write of the prefs, so the rotation settings are kept). */
async function writeCustomPresets(next: CustomPreset[]): Promise<CustomPreset[]> {
  const current = await dashboardsClient.getPrefs();
  const r = await dashboardsClient.putPrefs({ ...current, customPresets: next });
  return r.customPresets ?? next;
}

export function ThemePresetsPanel() {
  const design = useEditor((s) => s.doc?.design ?? null);
  const custom = useEditor((s) => s.customPresets);
  const readOnly = useEditor((s) => !!s.versionPreview);
  const listRef = useRef<HTMLUListElement>(null);

  const edited = useMemo(() => (design ? isPresetEdited(design, custom) : false), [design, custom]);
  const activeKnown = useMemo(() => !!design && !!presetStyle(design.preset, custom), [design, custom]);

  const apply = useCallback((id: string) => {
    const s = useEditor.getState();
    if (!s.doc || s.versionPreview) return;
    s.applyPreset(id);
  }, []);

  const resetToPreset = useCallback(() => {
    const s = useEditor.getState();
    if (!s.doc) return;
    s.applyPreset(s.doc.design.preset);
  }, []);

  // ↑ / ↓ move between cards (the list owns these keys)
  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const cards = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-cd-preset-apply]') ?? [])];
    const i = cards.indexOf(document.activeElement as HTMLElement);
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    if (j < 0 || j >= cards.length) return;
    e.preventDefault();
    e.stopPropagation();
    cards[j].focus();
    cards[j].scrollIntoView({ block: 'nearest' });
  };

  const removeCustom = useCallback(async (p: CustomPreset) => {
    const s = useEditor.getState();
    const before = s.customPresets;
    const next = before.filter((x) => x.id !== p.id);
    s.setCustomPresets(next);
    try {
      const stored = await writeCustomPresets(next);
      useEditor.getState().setCustomPresets(stored);
      toast({
        tone: 'info',
        title: t('Removed preset ‘{name}’', { name: p.name }),
        action: {
          label: t('Undo'),
          onClick: () => {
            const cur = useEditor.getState().customPresets;
            if (cur.some((x) => x.id === p.id)) return;
            const restored = [...cur];
            restored.splice(Math.min(before.indexOf(p), restored.length), 0, p);
            useEditor.getState().setCustomPresets(restored);
            writeCustomPresets(restored)
              .then((r) => useEditor.getState().setCustomPresets(r))
              .catch((e) => toast({ tone: 'crit', title: t('Could not restore the preset'), detail: errorMessage(e) }));
          },
        },
      });
    } catch (e) {
      useEditor.getState().setCustomPresets(before);
      toast({ tone: 'crit', title: t('Could not remove the preset'), detail: errorMessage(e) });
    }
  }, []);

  if (!design) return <div className="cd-presets" />;

  return (
    <div className="cd-presets" data-cd-panel="presets">
      <div className="cd-presets-head">
        <span className="cd-presets-title">{t('Theme presets')}</span>
        <span className="text-2xs text-fg-3">{t('Applies colours and style')}</span>
      </div>

      <div className="cd-presets-body">
        <ul ref={listRef} className="cd-presets-list" aria-label={t('Theme presets')} data-cc-keys onKeyDown={onListKeyDown}>
          {PRESETS.map((p) => (
            <PresetCard
              key={p.id}
              id={p.id}
              name={p.name}
              character={presetCharacter(p.id)}
              style={p.style}
              background={p.background}
              active={design.preset === p.id}
              edited={design.preset === p.id && edited}
              disabled={readOnly}
              onApply={apply}
              onReset={resetToPreset}
            />
          ))}
        </ul>

        {custom.length > 0 && (
          <>
            <h3 className="cd-presets-sub label-micro">{t('My presets')}</h3>
            <ul className="cd-presets-list" aria-label={t('My presets')} data-cc-keys onKeyDown={onListKeyDown}>
              {custom.map((p) => {
                const id = `custom:${p.id}`;
                const style = presetStyle(id, custom);
                if (!style) return null;
                return (
                  <PresetCard
                    key={p.id}
                    id={id}
                    name={p.name}
                    character={t('My preset')}
                    style={style}
                    active={design.preset === id}
                    edited={design.preset === id && edited}
                    disabled={readOnly}
                    onApply={apply}
                    onReset={resetToPreset}
                    onRemove={() => void removeCustom(p)}
                  />
                );
              })}
            </ul>
          </>
        )}

        {!activeKnown && (
          <p className="cd-presets-note">{t('The preset this design was based on is not available. Pick a preset to replace the style.')}</p>
        )}

        <SaveAsPreset design={design} disabled={readOnly} />
      </div>
      <LiveRegion />
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------

interface CardProps {
  id: string;
  name: string;
  character: string;
  style: PresetStyle;
  background?: Design['background'];
  active: boolean;
  edited: boolean;
  disabled: boolean;
  onApply: (id: string) => void;
  onReset: () => void;
  onRemove?: () => void;
}

function PresetCard({ id, name, character, style, background, active, edited, disabled, onApply, onReset, onRemove }: CardProps) {
  const uid = useId();
  return (
    <li className="cd-preset" data-active={active ? '1' : undefined}>
      {/* the whole card applies the preset; the links sit on top of this button */}
      <button
        type="button"
        className="cd-preset-apply"
        data-cd-preset-apply
        aria-pressed={active}
        aria-label={active ? (edited ? t('{name}, active, edited', { name }) : t('{name}, active', { name })) : t('Apply preset {name}', { name })}
        aria-describedby={character ? `${uid}-c` : undefined}
        disabled={disabled}
        onClick={() => {
          // the store confirms with a toast (announced by the toast region)
          if (!(active && !edited)) onApply(id);
        }}
      />
      <PresetMiniature style={style} background={background} />
      <div className="cd-preset-text">
        <span className="cd-preset-name">
          {name}
          {edited && <span className="cd-preset-edited"> · {t('edited')}</span>}
        </span>
        <span className="cd-preset-char" id={`${uid}-c`}>
          {character}
        </span>
        {(edited || onRemove) && (
          <span className="cd-preset-links">
            {edited && (
              <button type="button" className="cd-preset-link" disabled={disabled} onClick={onReset}>
                {t('Reset style to preset')}
              </button>
            )}
            {onRemove && (
              <button type="button" className="cd-preset-link" data-tone="danger" onClick={onRemove} aria-label={t('Remove preset ‘{name}’', { name })}>
                {t('Remove')}
              </button>
            )}
          </span>
        )}
      </div>
      {active && !edited && <Check className="cd-preset-check" aria-hidden />}
    </li>
  );
}

/** "Save current style as my preset": an inline name field (no dialog). */
function SaveAsPreset({ design, disabled }: { design: Design; disabled: boolean }) {
  const custom = useEditor((s) => s.customPresets);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const full = custom.length >= MAX_CUSTOM_PRESETS;

  useEffect(() => {
    if (open) inputRef.current?.select();
  }, [open]);

  const start = () => {
    setName(t('My preset {n}', { n: custom.length + 1 }));
    setError(null);
    setOpen(true);
  };
  const cancel = () => {
    setOpen(false);
    setError(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const save = async () => {
    const clean = name.trim().replace(/\s+/g, ' ');
    if (!clean) {
      setError(t('Enter a name.'));
      inputRef.current?.focus();
      return;
    }
    if (clean.length > LIMITS.nameChars) {
      setError(t('Use at most {n} characters.', { n: LIMITS.nameChars }));
      return;
    }
    const s = useEditor.getState();
    const entry: CustomPreset = { id: newPresetId(), name: clean, design: extractStyle(design) };
    const next = [...s.customPresets, entry];
    setBusy(true);
    try {
      const stored = await writeCustomPresets(next);
      useEditor.getState().setCustomPresets(stored);
      setOpen(false);
      toast({ tone: 'ok', title: t('Saved preset ‘{name}’', { name: clean }) });
      requestAnimationFrame(() => triggerRef.current?.focus());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <div className="cd-presets-save">
        <Button ref={triggerRef} variant="tertiary" size="sm" icon={<BookmarkPlus className="size-3.5" />} disabled={disabled || full} onClick={start} title={full ? t('Up to {n} own presets can be kept.', { n: MAX_CUSTOM_PRESETS }) : undefined}>
          {t('Save current style as my preset')}
        </Button>
        {full && <p className="cd-presets-note">{t('Up to {n} own presets can be kept.', { n: MAX_CUSTOM_PRESETS })}</p>}
      </div>
    );

  return (
    <form
      className="cd-presets-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className="label-micro" htmlFor={fieldId}>
        {t('Preset name')}
      </label>
      <input
        id={fieldId}
        ref={inputRef}
        className="cc-input"
        value={name}
        maxLength={LIMITS.nameChars}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-err` : undefined}
        onChange={(e) => {
          setName(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        }}
      />
      {error && (
        <p id={`${fieldId}-err`} className="text-xs text-crit-fg">
          {error}
        </p>
      )}
      <div className="cd-presets-form-actions">
        <Button type="button" variant="tertiary" size="sm" onClick={cancel} disabled={busy}>
          {t('Cancel')}
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={busy}>
          {busy ? t('Saving…') : t('Save preset')}
        </Button>
      </div>
    </form>
  );
}
