// German translations of the editor fixes (FIX-editor): "Move to group ▸", "Replace with …", per-variant bare
// notes in the properties panel.
export const cdFixEditor: Record<string, string> = {
  // Move to group (store step names, action bar ⋯, Outline)
  'Move to group…': 'In Gruppe verschieben …',
  'Move to group': 'In Gruppe verschieben',
  'Group {n}': 'Gruppe {n}',
  'Move ‘{name}’ to group ‘{group}’': '‚{name}‘ in Gruppe ‚{group}‘ verschieben',
  'Move to group ‘{group}’': 'In Gruppe ‚{group}‘ verschieben',
  // Replace with … (properties source footer)
  'Replace with ‘{type}’': 'Ersetzen durch ‚{type}‘',
  'Replace ‘{name}’ with ‘{type}’': '‚{name}‘ durch ‚{type}‘ ersetzen',
  // widgets without a panel in their variant
  'This variant has no panel surface. Background, border and shadow apply to the variants with a panel.':
    'Diese Variante hat keine Fläche. Hintergrund, Rahmen und Schatten gelten für die Varianten mit Fläche.',
  'This variant is drawn without a panel, so it has no header.': 'Diese Variante wird ohne Fläche gezeichnet und hat daher keine Kopfzeile.',
};
