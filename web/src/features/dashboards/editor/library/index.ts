// Left panel of the dashboard editor (role LIBRARY): widget library, outline and theme presets.
// All components are prop-less and read / drive the editor store (editor/store.ts useEditor).
//
//   <LibraryPanel/>       Build mode: tabs Widgets · Outline; Design mode: theme presets (the whole left panel)
//   <WidgetLibrary/>      tab "Widgets" (§5.3)
//   <Outline/>            tab "Outline" (§5.3, tree)
//   <ThemePresetsPanel/>  Design mode (§8.1)
//
// Helpers: focusLibrarySearch() for the editor's '/' key, addFromLibrary(type) (same as clicking a tile),
// LIBRARY_DRAG_MIME (dataTransfer type of a tile drag; the canvas reads the type from useEditor().dragType).
export { LibraryPanel } from './LibraryPanel';
export { WidgetLibrary, addFromLibrary } from './WidgetLibrary';
export { Outline } from './Outline';
export { ThemePresetsPanel } from './ThemePresetsPanel';
export { focusLibrarySearch, useLibraryPanel, type LibraryTab } from './panelState';
export { LIBRARY_DRAG_MIME } from './WidgetTile';
