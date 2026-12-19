// One library tile (spec §5.3): glyph of the default variant, name, default size or limitation, "on canvas" tag.
// A button: click / tap / Enter adds the widget; with a fine pointer it is also an HTML5 drag source for the
// canvas (the canvas reads the type from the editor store's dragType).

import { memo, useState, type FocusEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '@/i18n';
import type { Availability, WidgetType } from '../../widgets/types';
import { glyphKind, WidgetGlyph } from './glyphs';
import { isUnavailableTile, tileState, type TileNote } from './catalog';

/** MIME type of a library drag (in addition to text/plain, which Firefox needs to start a drag). */
export const LIBRARY_DRAG_MIME = 'application/x-ucc-widget';

export interface WidgetTileProps {
  def: WidgetType;
  availability: Availability | undefined;
  note: TileNote;
  used: boolean;
  /** roving tab stop of the tile grid */
  tabbable: boolean;
  /** coarse pointer: tap adds, no drag, no preview */
  coarse: boolean;
  disabled: boolean;
  describedBy?: string;
  onAdd: (type: string) => void;
  onFocusTile: (type: string) => void;
  onPreview: (type: string, el: HTMLElement | null, delayed: boolean) => void;
  onDragType: (type: string | null) => void;
}

export const WidgetTile = memo(function WidgetTile({ def, availability, note, used, tabbable, coarse, disabled, describedBy, onAdd, onFocusTile, onPreview, onDragType }: WidgetTileProps) {
  const [dragging, setDragging] = useState(false);
  const na = isUnavailableTile(tileState(availability));
  const name = t(def.name);

  return (
    <button
      type="button"
      className="cd-tile"
      data-cd-tile={def.type}
      data-na={na ? '1' : undefined}
      data-dragging={dragging ? '1' : undefined}
      data-coarse={coarse ? '1' : undefined}
      tabIndex={tabbable ? 0 : -1}
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      draggable={!coarse && !disabled}
      onClick={() => {
        if (disabled) return;
        onPreview(def.type, null, false);
        onAdd(def.type);
      }}
      onFocus={(e: FocusEvent<HTMLButtonElement>) => {
        onFocusTile(def.type);
        // keyboard focus opens the preview like hover (a click focuses too: no preview then)
        if (!coarse && e.currentTarget.matches(':focus-visible')) onPreview(def.type, e.currentTarget, true);
      }}
      onBlur={() => onPreview(def.type, null, false)}
      onPointerEnter={(e: ReactPointerEvent<HTMLButtonElement>) => {
        if (e.pointerType === 'mouse' && !coarse) onPreview(def.type, e.currentTarget, true);
      }}
      onPointerLeave={() => onPreview(def.type, null, false)}
      onDragStart={(e) => {
        if (disabled || coarse) {
          e.preventDefault();
          return;
        }
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', def.type);
        try {
          e.dataTransfer.setData(LIBRARY_DRAG_MIME, def.type);
        } catch {
          /* some browsers reject custom types */
        }
        onPreview(def.type, null, false);
        setDragging(true);
        onDragType(def.type);
      }}
      onDragEnd={() => {
        setDragging(false);
        onDragType(null);
      }}
    >
      {used && <span className="cd-tile-used">{t('on canvas')}</span>}
      <span className="cd-tile-glyph" aria-hidden>
        <WidgetGlyph kind={glyphKind(def)} />
      </span>
      <span className="cd-tile-text">
        <span className="cd-tile-name">{name}</span>
        <span className="cd-tile-sub" data-kind={note.kind}>
          {note.kind === 'size' ? <span className="sr-only">{t('Default size')} </span> : null}
          {note.text}
        </span>
      </span>
    </button>
  );
});
