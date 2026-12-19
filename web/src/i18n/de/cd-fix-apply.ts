// German strings added by the review fixes of the Custom Dashboard (security, state, performance, accessibility,
// spec findings). Keys that other dictionaries already translate are not repeated here.
export const cdFixApply: Record<string, string> = {
  // import of a background image (SEC-1)
  'Removed: the background image is larger than 8192 pixels per side.': 'Entfernt: Das Hintergrundbild ist größer als 8192 Pixel pro Seite.',
  'The background image could not be read.': 'Das Hintergrundbild konnte nicht gelesen werden.',
  'The background image is larger than 8192 pixels per side.': 'Das Hintergrundbild ist größer als 8192 Pixel pro Seite.',

  // editor help ('?') and keyboard (A11Y-4)
  'App': 'App',

  // announcements and focus (A11Y-6, A11Y-9, A11Y-13)
  'Replaced ‘{name}’ with ‘{type}’.': '‘{name}’ durch ‘{type}’ ersetzt.',
  'Cut ‘{name}’.': '‘{name}’ ausgeschnitten.',
  'Cut {n} item.': '{n} Element ausgeschnitten.',
  'Cut {n} items.': '{n} Elemente ausgeschnitten.',
  'Grouped {n} widget.': '{n} Widget gruppiert.',
  'Grouped {n} widgets.': '{n} Widgets gruppiert.',
  'Ungrouped ‘{name}’.': 'Gruppierung von ‘{name}’ aufgehoben.',
  '{name}, selected': '{name}, ausgewählt',

  // chart text summary (A11Y-8)
  '{title}, {range}: {values}': '{title}, {range}: {values}',
  '{name}: no data': '{name}: keine Daten',
  '{name} {latest} (min {min}, max {max})': '{name} {latest} (Min. {min}, Max. {max})',

  // unknown widget (R4)
  'Replace …': 'Ersetzen …',
  'Replace with': 'Ersetzen durch',

  // GPU passed through without a known VM name (R7)
  'The GPU is passed through to a VM.': 'Die GPU ist an eine VM durchgereicht.',

  // help dialog of the shell (R8)
  'Kiosk mode · on Custom Dashboard: Present': 'Kioskmodus · im Custom Dashboard: Präsentieren',

  // Geo map setting (R12)
  'Location labels': 'Ortsbeschriftungen',
};
