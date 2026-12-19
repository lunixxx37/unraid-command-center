// Curated lucide icon names for widget and header icons (spec §5.6.2 icon picker, §5.6.4 Identity).
// Names are lucide's kebab-case ids; the UI kit maps them to components. Imported documents may only reference
// these names (model/validate.ts).

// Same names and order as ICONSET in components/ui/iconset.ts (the picker and renderer), so a picked icon always
// survives validation and every valid name renders. Keep both lists in sync.
export const CURATED_ICONS: readonly string[] = [
  'cpu', 'microchip', 'gpu', 'memory-stick', 'circuit-board', 'pc-case', 'server', 'server-cog', 'monitor', 'laptop',
  'smartphone', 'tablet', 'tv', 'fan', 'thermometer', 'power', 'plug', 'battery-charging', 'hard-drive',
  'hard-drive-download', 'hard-drive-upload', 'database', 'database-backup', 'disc', 'archive', 'folder',
  'folder-open', 'file', 'file-text', 'save', 'network', 'router', 'wifi', 'signal', 'antenna', 'satellite',
  'ethernet-port', 'cable', 'globe', 'earth', 'cloud', 'cloud-download', 'cloud-upload', 'download', 'upload',
  'arrow-down-up', 'shield', 'shield-check', 'shield-alert', 'shield-x', 'lock', 'lock-open', 'key', 'fingerprint',
  'siren', 'radar', 'container', 'box', 'boxes', 'package', 'terminal', 'code', 'binary', 'git-branch', 'webhook',
  'workflow', 'bot', 'bug', 'activity', 'gauge', 'chart-line', 'chart-area', 'chart-column', 'chart-pie',
  'trending-up', 'trending-down', 'layout-dashboard', 'layout-grid', 'bell', 'circle-check', 'circle-alert',
  'triangle-alert', 'info', 'clock', 'alarm-clock', 'timer', 'hourglass', 'calendar', 'calendar-clock', 'refresh-cw',
  'list-checks', 'house', 'film', 'clapperboard', 'music', 'camera', 'image', 'video', 'gamepad-2', 'lightbulb', 'rss',
  'zap', 'flame', 'droplet', 'wind', 'star', 'heart', 'heart-pulse', 'sparkles', 'rocket', 'target', 'map-pin', 'mail',
  'user', 'users', 'message-square', 'send', 'search', 'settings', 'wrench', 'link', 'unplug',
];

const SET = new Set(CURATED_ICONS);

export function isCuratedIcon(name: unknown): name is string {
  return typeof name === 'string' && SET.has(name);
}

/** 'chart-no-axes-column' → 'ChartNoAxesColumn' (lucide-react export name). */
export function iconComponentName(name: string): string {
  return name
    .split('-')
    .map((p) => (p ? p[0].toUpperCase() + p.slice(1) : p))
    .join('');
}
