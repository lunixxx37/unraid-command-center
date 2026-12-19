// German strings of the widget surface editing UI (Custom Dashboard: Design › Style › Widget surface with the
// dashboard-wide widget opacity and frosted glass, and the inherited value in Appearance › Opacity).
export const cdGlassUi: Record<string, string> = {
  // Design › Style › Widget surface
  'Widget surface': 'Widget-Oberfläche',
  'Widget opacity': 'Widget-Deckkraft',
  'Applies to every widget surface; content is never dimmed. A widget’s own opacity wins.':
    'Gilt für jede Widget-Oberfläche; Inhalte werden nie abgedunkelt. Die eigene Deckkraft eines Widgets hat Vorrang.',
  'Frosted glass': 'Milchglas',
  'Blurs what lies behind see-through widgets, e.g. a background image. Costs GPU time on slow wall displays.':
    'Macht unscharf, was hinter durchscheinenden Widgets liegt, z. B. ein Hintergrundbild. Kostet GPU-Leistung auf langsamen Wanddisplays.',
  'Glass shows only on widgets below 100 % opacity.': 'Milchglas wirkt nur bei Widgets unter 100 % Deckkraft.',
  'Low opacity over a busy image can hurt legibility; frosted glass helps.':
    'Geringe Deckkraft über einem unruhigen Bild kann die Lesbarkeit verschlechtern; Milchglas hilft.',
  // undo step names
  'Change widget opacity': 'Widget-Deckkraft ändern',
  'Change frosted glass': 'Milchglas ändern',
  // Appearance › Opacity
  'Follows the dashboard: {n} %': 'Folgt dem Dashboard: {n} %',
  'Follows the group: {n} %': 'Folgt der Gruppe: {n} %',
  'Follows the group or the dashboard: {n} %': 'Folgt der Gruppe oder dem Dashboard: {n} %',
  '“Reduce transparency” is on in Settings › Appearance, so surfaces stay opaque on this device.': '„Transparenz reduzieren“ ist unter Einstellungen › Darstellung eingeschaltet, daher bleiben die Flächen auf diesem Gerät deckend.',
};
