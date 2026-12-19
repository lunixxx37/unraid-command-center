// Widget library, tab "Widgets" (spec §5.3): search ('/'), category chips, "Available on this server only",
// category groups with "available of total", tiles in two columns, a collapsed hatched row "Not available on
// this server · n" per category, live preview on hover / focus, add by click / tap / Enter or by dragging onto
// the canvas. Prop-less: reads and drives the editor store.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, CircleSlash, Info, SearchX } from 'lucide-react';
import { t, tn, useLocale } from '@/i18n';
import { useMedia } from '@/lib/hooks';
import { Button, Chip, Kbd, SearchInput, Toggle } from '@/components/ui';
import { defaultSize } from '../../layout/derive';
import { allWidgets, sectionOf } from '../../model/traverse';
import type { DashboardDoc, Device } from '../../model/types';
import { WIDGETS } from '../../widgets/registry';
import { WIDGET_CATEGORIES, type WidgetCategory, type WidgetType } from '../../widgets/types';
import { registryLookup, useEditor } from '../store';
import { categoryCount, categoryLabel, isUnavailableTile, matchesQuery, searchText, tileNote, tileState, type TileState } from './catalog';
import { announce, revealOnCanvas, useLibraryPanel, useSlashToSearch } from './panelState';
import { useTypeAvailability } from './useTypeAvailability';
import { WidgetTile } from './WidgetTile';
import { WidgetPreview } from './WidgetPreview';
import { LiveRegion } from './LiveRegion';
import './library.css';

type CategoryFilter = 'all' | WidgetCategory;

/** A translated sentence with a key hint in place of {key}. */
function withKey(text: string, key: ReactNode): ReactNode {
  const i = text.indexOf('{key}');
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      {key}
      {text.slice(i + 5)}
    </>
  );
}
const PREVIEW_DELAY = 400;
/** last focus request of the search that was served (module level: survives tab switches) */
let handledSearchFocus = 0;

/** Default size of a type on the edited device grid (what lands on the canvas). */
function sizeOn(def: WidgetType, device: Device, doc: DashboardDoc | null): { w: number; h: number } {
  if (!doc) return { w: def.size.w, h: def.size.h };
  const probe = { kind: 'widget' as const, id: '__lib', type: def.type, title: null, settings: {} };
  return defaultSize(probe, device, doc.cols[device], registryLookup);
}

/** Add a widget to the selected section (otherwise the last one), select it and bring it into view (§5.3). */
export function addFromLibrary(type: string): void {
  const s = useEditor.getState();
  if (!s.doc || s.versionPreview) return;
  const sel = s.selection;
  const fromItem = sel.items[0] ? sectionOf(s.doc, sel.items[0])?.id : undefined;
  const section = sel.section ?? fromItem ?? s.doc.sections[s.doc.sections.length - 1]?.id;
  const id = s.addWidget(type, section);
  if (!id) return;
  const def = WIDGETS.find((w) => w.type === type);
  announce(t('Added ‘{name}’.', { name: def ? t(def.name) : type }));
  revealOnCanvas(id);
}

export function WidgetLibrary() {
  useSlashToSearch();
  const locale = useLocale();
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const readOnly = useEditor((s) => !!s.versionPreview);
  const setDragType = useEditor((s) => s.setDragType);
  const availableOnly = useLibraryPanel((s) => s.availableOnly);
  const setAvailableOnly = useLibraryPanel((s) => s.setAvailableOnly);
  const searchFocus = useLibraryPanel((s) => s.searchFocus);
  const coarse = useMedia('(pointer: coarse)');
  const avail = useTypeAvailability();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [openNa, setOpenNa] = useState<ReadonlySet<WidgetCategory>>(new Set());
  const [focusType, setFocusType] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ type: string; el: HTMLElement } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewId = useId();
  const naIdBase = useId();

  // '/' or focusLibrarySearch(): focus the field once per request (also when this tab mounts because of it)
  useEffect(() => {
    if (searchFocus <= handledSearchFocus) return;
    handledSearchFocus = searchFocus;
    const input = searchRef.current?.querySelector('input');
    input?.focus();
    input?.select();
  }, [searchFocus]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // search index (rebuilt on a language change)
  const index = useMemo(() => WIDGETS.map((def) => ({ def, text: searchText(def) })), [locale]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = useMemo(() => {
    const m = new Set<string>();
    if (doc) for (const w of allWidgets(doc)) m.add(w.type);
    return m;
  }, [doc]);

  const cols = doc?.cols[device];
  const sizes = useMemo(() => new Map(WIDGETS.map((def) => [def.type, sizeOn(def, device, doc)])), [device, cols]); // eslint-disable-line react-hooks/exhaustive-deps

  // second tile lines, stable per type so memoised tiles skip re-renders on unrelated document edits
  const notes = useMemo(
    () => new Map(WIDGETS.map((def) => [def.type, tileNote(def, avail.byType.get(def.type), sizes.get(def.type) ?? def.size, avail.igpuOnly)])),
    [avail, sizes, locale], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const matching = useMemo(() => index.filter((x) => matchesQuery(x.text, query)).map((x) => x.def), [index, query]);
  const chipCounts = useMemo(() => {
    const c = new Map<CategoryFilter, number>([['all', matching.length]]);
    for (const def of matching) c.set(def.category, (c.get(def.category) ?? 0) + 1);
    return c;
  }, [matching]);
  const shown = useMemo(() => (category === 'all' ? matching : matching.filter((d) => d.category === category)), [matching, category]);

  const stateOf = useCallback((def: WidgetType): TileState => tileState(avail.byType.get(def.type)), [avail]);

  const groups = useMemo(
    () =>
      WIDGET_CATEGORIES.map((cat) => {
        const all = shown.filter((d) => d.category === cat);
        const total = WIDGETS.filter((d) => d.category === cat).map(stateOf);
        const ok = availableOnly ? all.filter((d) => !isUnavailableTile(stateOf(d))) : all;
        const na = availableOnly ? all.filter((d) => isUnavailableTile(stateOf(d))) : [];
        return { cat, ok, na, count: categoryCount(total) };
      }).filter((g) => g.ok.length + g.na.length > 0),
    [shown, availableOnly, stateOf],
  );

  const availableHits = shown.filter((d) => !isUnavailableTile(stateOf(d))).length;
  const onlyUnavailable = availableOnly && query.trim() !== '' && shown.length > 0 && availableHits === 0;

  // tiles in display order (for the roving tab stop)
  const visibleTypes = useMemo(() => {
    const out: string[] = [];
    for (const g of groups) {
      for (const d of g.ok) out.push(d.type);
      if (openNa.has(g.cat)) for (const d of g.na) out.push(d.type);
    }
    return out;
  }, [groups, openNa]);
  const tabStop = focusType && visibleTypes.includes(focusType) ? focusType : visibleTypes[0];

  // ---- preview (400 ms after hover or keyboard focus; never with a coarse pointer, never while dragging)
  const onPreview = useCallback(
    (type: string, el: HTMLElement | null, delayed: boolean) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!el) {
        setPreview((p) => (p && p.type === type ? null : p));
        return;
      }
      if (coarse || useEditor.getState().dragType) return;
      if (!delayed) setPreview({ type, el });
      else timer.current = setTimeout(() => setPreview({ type, el }), PREVIEW_DELAY);
    },
    [coarse],
  );
  const closePreview = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setPreview(null);
  }, []);

  const onFocusTile = useCallback((type: string) => setFocusType(type), []);
  const onDragType = useCallback(
    (type: string | null) => {
      closePreview();
      setDragType(type);
    },
    [closePreview, setDragType],
  );

  // ---- keyboard: arrows move between tiles by geometry, Home / End, ArrowUp from the first row to the search
  const onBodyKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const tile = target.closest<HTMLElement>('[data-cd-tile]');
    if (!tile) return;
    const tiles = [...(bodyRef.current?.querySelectorAll<HTMLElement>('[data-cd-tile]') ?? [])];
    const i = tiles.indexOf(tile);
    let next: HTMLElement | null | undefined;
    const r = tile.getBoundingClientRect();
    const nearest = (cands: HTMLElement[]) => {
      let best: HTMLElement | null = null;
      let bd = Infinity;
      for (const c of cands) {
        const cr = c.getBoundingClientRect();
        const d = Math.abs(cr.top - r.top) * 4 + Math.abs(cr.left - r.left);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      return best;
    };
    switch (e.key) {
      case 'ArrowRight':
        next = tiles[i + 1];
        break;
      case 'ArrowLeft':
        next = tiles[i - 1];
        break;
      case 'ArrowDown':
        next = nearest(tiles.filter((c) => c.getBoundingClientRect().top > r.top + 4));
        break;
      case 'ArrowUp': {
        const above = tiles.filter((c) => c.getBoundingClientRect().top < r.top - 4);
        next = above.length ? nearest(above) : null;
        if (!above.length) {
          e.preventDefault();
          searchRef.current?.querySelector('input')?.focus();
          return;
        }
        break;
      }
      case 'Home':
        next = tiles[0];
        break;
      case 'End':
        next = tiles[tiles.length - 1];
        break;
      case 'Escape':
        if (preview) {
          e.preventDefault();
          closePreview();
        }
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (next) {
      if (next.dataset.cdTile) setFocusType(next.dataset.cdTile);
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
    }
  };

  const onSearchKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && visibleTypes.length > 0)) {
      const first = bodyRef.current?.querySelector<HTMLElement>(`[data-cd-tile="${tabStop ?? ''}"]`) ?? bodyRef.current?.querySelector<HTMLElement>('[data-cd-tile]');
      if (!first) return;
      e.preventDefault();
      if (e.key === 'Enter' && visibleTypes.length === 1) {
        addFromLibrary(visibleTypes[0]);
        return;
      }
      first.focus();
    }
  };

  const toggleNa = (cat: WidgetCategory) =>
    setOpenNa((s) => {
      const n = new Set(s);
      if (n.has(cat)) n.delete(cat);
      else n.add(cat);
      return n;
    });

  const previewDef = preview ? WIDGETS.find((d) => d.type === preview.type) : undefined;

  const renderTiles = (defs: WidgetType[]) => (
    <div className="cd-lib-tiles">
      {defs.map((def) => {
        const a = avail.byType.get(def.type);
        return (
            <WidgetTile
              key={def.type}
              def={def}
              availability={a}
              note={notes.get(def.type)!}
              used={used.has(def.type)}
              tabbable={def.type === tabStop}
              coarse={coarse}
              disabled={readOnly || !doc}
              describedBy={preview?.type === def.type ? previewId : undefined}
              onAdd={addFromLibrary}
              onFocusTile={onFocusTile}
              onPreview={onPreview}
              onDragType={onDragType}
            />
        );
      })}
    </div>
  );

  return (
    <div ref={rootRef} className="cd-lib" data-cd-panel="library">
      <div className="cd-lib-head">
        <div ref={searchRef} className="cd-lib-search" onKeyDown={onSearchKeyDown}>
          <SearchInput value={query} onChange={setQuery} placeholder={t('Search {n} widgets …', { n: WIDGETS.length })} />
          {!query && (
            <span className="cd-lib-search-kbd" aria-hidden>
              <Kbd>/</Kbd>
            </span>
          )}
        </div>
        <div className="cd-lib-chips" role="group" aria-label={t('Categories')}>
          <Chip active={category === 'all'} count={chipCounts.get('all') ?? 0} onClick={() => setCategory('all')}>
            {t('All')}
          </Chip>
          {WIDGET_CATEGORIES.map((c) => (
            <Chip key={c} active={category === c} count={chipCounts.get(c) ?? 0} onClick={() => setCategory(category === c ? 'all' : c)}>
              {categoryLabel(c)}
            </Chip>
          ))}
        </div>
        <div className="cd-lib-switch">
          <Toggle checked={availableOnly} onChange={setAvailableOnly} label={t('Available on this server only')} />
        </div>
      </div>

      <div
        ref={bodyRef}
        className="cd-lib-body"
        data-cc-keys
        onKeyDown={onBodyKeyDown}
        onScroll={preview ? closePreview : undefined}
        aria-label={t('Widgets')}
        role="region"
      >
        {shown.length === 0 ? (
          <div className="cd-lib-empty">
            <SearchX className="size-5 text-fg-3" aria-hidden />
            <p className="text-sm text-fg-2">{query ? t('No widget matches ‘{query}’', { query: query.trim() }) : t('No widgets in this category')}</p>
            <Button
              variant="tertiary"
              size="sm"
              onClick={() => {
                setQuery('');
                setCategory('all');
                searchRef.current?.querySelector('input')?.focus();
              }}
            >
              {query ? t('Clear search') : t('Show all categories')}
            </Button>
          </div>
        ) : onlyUnavailable ? (
          <div className="cd-lib-empty">
            <CircleSlash className="size-5 text-fg-3" aria-hidden />
            <p className="text-sm text-fg-2">{tn(shown.length, '{n} match is not available on this server', '{n} matches are not available on this server')}</p>
            <Button variant="tertiary" size="sm" onClick={() => setAvailableOnly(false)}>
              {t('Show unavailable widgets')}
            </Button>
          </div>
        ) : (
          groups.map((g) => {
            const naOpen = openNa.has(g.cat);
            const naId = `${naIdBase}-${g.cat}`;
            return (
              <section key={g.cat} className="cd-lib-group" aria-labelledby={`${naIdBase}-h-${g.cat}`}>
                <h3 className="cd-lib-cat" id={`${naIdBase}-h-${g.cat}`}>
                  <span className="label-micro grow">{categoryLabel(g.cat)}</span>
                  <span className="cd-lib-cat-n num" aria-label={avail.loading ? t('checking …') : undefined}>
                    {g.count}
                  </span>
                </h3>
                {g.ok.length > 0 && renderTiles(g.ok)}
                {g.na.length > 0 && (
                  <>
                    <button type="button" className="cd-lib-na hatch" aria-expanded={naOpen} aria-controls={naId} onClick={() => toggleNa(g.cat)}>
                      <CircleSlash className="size-3 flex-none" aria-hidden />
                      <span className="grow text-left">{t('Not available on this server · {n}', { n: g.na.length })}</span>
                      <ChevronDown className="cd-lib-na-chev size-3 flex-none" aria-hidden />
                    </button>
                    <div id={naId} hidden={!naOpen} className="cd-lib-na-tiles">
                      {naOpen && renderTiles(g.na)}
                    </div>
                  </>
                )}
              </section>
            );
          })
        )}
      </div>

      <div className="cd-lib-foot">
        <Info className="size-3 flex-none" aria-hidden />
        {coarse ? (
          <span>{t('Tap a widget to add it')}</span>
        ) : (
          <span className="truncate">{withKey(t('Drag to the canvas or press {key}'), <Kbd>Enter</Kbd>)}</span>
        )}
      </div>

      {preview && previewDef && doc && preview.el.isConnected && (
        <WidgetPreview
          id={previewId}
          def={previewDef}
          availability={avail.byType.get(previewDef.type)}
          anchor={preview.el}
          panel={rootRef.current}
          design={doc.design}
          size={sizes.get(previewDef.type) ?? previewDef.size}
          onClose={closePreview}
        />
      )}
      <LiveRegion />
    </div>
  );
}
