// The editor's one polite announcer (spec §13 "Announcements", A11Y-15): the canvas, the left panel and the phone
// Arrange view all write here, and one region (library/LiveRegion.tsx, mounted by EditorPage and the panels; only
// the first mounted one renders) reads it, so messages keep their order and none is lost. Live values are never
// announced.
import { create } from 'zustand';

interface Announcer {
  text: string;
  n: number;
  say(text: string): void;
}

export const useAnnouncer = create<Announcer>((set, get) => ({
  text: '',
  n: 0,
  say: (text) => set({ text, n: get().n + 1 }),
}));

export const announce = (text: string): void => useAnnouncer.getState().say(text);
