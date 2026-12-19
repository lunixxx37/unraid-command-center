// Small UI state of the left editor panel that must survive a remount (tab, filter switch) and a few helpers
// shared by the library, the outline and the preset list: '/' to search, announcements, revealing on canvas.

import { useEffect } from 'react';
import { create } from 'zustand';
import { isModalOpen } from '@/components/ui/overlay';
import { useEditor } from '../store';

export type LibraryTab = 'widgets' | 'outline';

const AVAILABLE_ONLY_KEY = 'ucc.cd.library.availableOnly';

function readAvailableOnly(): boolean {
  try {
    return localStorage.getItem(AVAILABLE_ONLY_KEY) !== '0';
  } catch {
    return true;
  }
}

interface LibraryPanelState {
  tab: LibraryTab;
  /** "Available on this server only" (default on, remembered per browser) */
  availableOnly: boolean;
  /** increments when the search should take focus ('/', focusLibrarySearch) */
  searchFocus: number;
  setTab(t: LibraryTab): void;
  setAvailableOnly(v: boolean): void;
}

export const useLibraryPanel = create<LibraryPanelState>((set) => ({
  tab: 'widgets',
  availableOnly: readAvailableOnly(),
  searchFocus: 0,
  setTab: (tab) => set({ tab }),
  setAvailableOnly: (v) => {
    try {
      localStorage.setItem(AVAILABLE_ONLY_KEY, v ? '1' : '0');
    } catch {
      /* private mode */
    }
    set({ availableOnly: v });
  },
}));

/**
 * Focus the library search (key '/', §5.7): opens the library panel if it is collapsed, switches to the
 * Widgets tab and focuses the field. Safe to call from the editor's key handler.
 */
export function focusLibrarySearch(): void {
  const ed = useEditor.getState();
  if (ed.mode !== 'build') ed.setMode('build');
  if (!ed.libraryOpen) ed.toggle('libraryOpen');
  useLibraryPanel.setState((s) => ({ tab: 'widgets', searchFocus: s.searchFocus + 1 }));
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

// '/' fallback: one window listener (bubble phase) while any library panel component is mounted. The editor's
// own key hook may already handle '/' (and stop it); this only acts when nobody did.
let slashUsers = 0;
const onSlash = (e: KeyboardEvent) => {
  if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (isTypingTarget(e.target) || isModalOpen()) return;
  if (useEditor.getState().preview) return;
  e.preventDefault();
  focusLibrarySearch();
};

export function useSlashToSearch(): void {
  useEffect(() => {
    if (slashUsers++ === 0) window.addEventListener('keydown', onSlash);
    return () => {
      if (--slashUsers === 0) window.removeEventListener('keydown', onSlash);
    };
  }, []);
}

// ---- announcements: the editor's single announcer (editor/announcer.ts); live values are never announced, §13
export { announce, useAnnouncer } from '../announcer';

// ---- canvas reveal

function prefersReducedMotion(): boolean {
  if (typeof document === 'undefined') return true;
  const m = document.documentElement.getAttribute('data-motion');
  if (m === 'reduced') return true;
  if (m === 'full') return false;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Scroll the canvas so that an item is visible (the renderer marks every item with data-cd-id). Runs after the
 * next paint so a just-added item exists. The canvas may scroll as well; both aim at the same element.
 */
export function revealOnCanvas(id: string | null | undefined): void {
  if (!id || typeof document === 'undefined') return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const esc = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/[^\w-]/g, '');
      const el = document.querySelector<HTMLElement>(`.cd-root [data-cd-id="${esc}"]`) ?? document.querySelector<HTMLElement>(`[data-cd-grid="${esc}"]`);
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }),
  );
}
