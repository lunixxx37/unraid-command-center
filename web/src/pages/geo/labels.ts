// Label placement of the world map (DESIGN §7.6): cluster labels ("4 locations 39", a city) must not overlap each
// other or the server label. Screen-space boxes in px; pure, so it is testable without a chart.

export interface Box { x: number; y: number; w: number; h: number }

export function boxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

/** Box of an ECharts label at position 'right' of a symbol of `size` px centred at `px` (`dx`: symbolOffset x). */
export function rightLabelBox(px: [number, number], size: number, distance: number, w: number, h: number, dx = 0): Box {
  return { x: px[0] + dx + size / 2 + distance, y: px[1] - h / 2, w, h };
}

/** Box of an ECharts label at position 'bottom' of a symbol of `size` px centred at `px`. */
export function bottomLabelBox(px: [number, number], size: number, distance: number, w: number, h: number): Box {
  return { x: px[0] - w / 2, y: px[1] + size / 2 + distance, w, h };
}

/**
 * Keys of the candidates whose label is shown. Candidates come most important first; each one is shown only if its
 * box keeps `gap` px clear of the reserved boxes (server marker and label) and of every label shown before it.
 */
export function pickLabels<K>(cands: { key: K; box: Box }[], reserved: Box[] = [], gap = 2): Set<K> {
  const taken = [...reserved];
  const shown = new Set<K>();
  for (const c of cands) {
    if (taken.some((b) => boxesOverlap(c.box, b, gap))) continue;
    taken.push(c.box);
    shown.add(c.key);
  }
  return shown;
}
