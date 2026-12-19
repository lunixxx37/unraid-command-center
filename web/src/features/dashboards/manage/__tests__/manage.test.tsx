// @vitest-environment jsdom
// MANAGE: import / export round trip, import warnings, blueprint drawing, range-switch rule and the route URLs.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DASHBOARD_FORMAT, LIMITS, type DashboardDoc } from '../../model/types';
import { buildExport } from '../../model/validate';
import { allWidgets } from '../../model/traverse';
import { buildFromTemplate, TEMPLATES } from '../../templates';

vi.mock('@/lib/live', async (orig) => ({
  ...(await orig<typeof import('@/lib/live')>()),
  useTopic: () => ({ data: undefined, ts: null }),
  useStream: () => undefined,
  getLatest: () => undefined,
}));

const { readImportFile, serverChecks, liveWidgetChecks, liveTopics, refreshLiveChecks, LIVE_MSG } = await import('../import');
const { RecentlyDeleted, purgeLabel } = await import('../RecentlyDeleted');
const { Blueprint } = await import('../Blueprint');
const { followsDashboardRange, parseRange } = await import('../ViewMode');
const { editUrl, presentUrl, viewUrl, allUrl } = await import('../actions');
const { docAvailability } = await import('../availability');
const { formatKiB } = await import('../export');
const { getWidgetType } = await import('../../widgets/registry');

const fileOf = (text: string, name = 'board.json') => new File([text], name, { type: 'application/json' });

describe('import', () => {
  it('round-trips an exported template with new ids and no errors', async () => {
    const doc = buildFromTemplate('main-overview');
    const text = JSON.stringify(buildExport('Main Overview', doc, { appVersion: 'test' }));
    const c = await readImportFile(fileOf(text, 'ucc-dashboard-main-overview-2026-12-19.json'), { existingIds: () => false, sources: undefined });
    expect(c.doc).not.toBeNull();
    expect(c.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(c.name).toBe('Main Overview');
    const before = new Set(allWidgets(doc).map((w) => w.id));
    for (const w of allWidgets(c.doc!)) expect(before.has(w.id)).toBe(false);
    expect(allWidgets(c.doc!)).toHaveLength(allWidgets(doc).length);
  });

  it('blocks a file that is not JSON or not a dashboard export', async () => {
    const a = await readImportFile(fileOf('{"format": '), { existingIds: () => false, sources: undefined });
    expect(a.doc).toBeNull();
    expect(a.issues[0].severity).toBe('error');
    const b = await readImportFile(fileOf(JSON.stringify({ hello: 1 })), { existingIds: () => false, sources: undefined });
    expect(b.doc).toBeNull();
    expect(b.issues[0].path).toBe('format');
  });

  it('blocks a file above the file limit without reading it', async () => {
    const big = 'x'.repeat(LIMITS.fileBytes + 1024);
    const c = await readImportFile(fileOf(big), { existingIds: () => false, sources: undefined });
    expect(c.doc).toBeNull();
    expect(c.issues[0].message).toMatch(/limit is/);
  });

  it('keeps an unknown widget type as a warning', async () => {
    const doc = buildFromTemplate('minimal');
    const first = doc.sections[0].items[0];
    if (first.kind === 'widget') first.type = 'net.packetloss';
    const c = await readImportFile(fileOf(JSON.stringify({ format: DASHBOARD_FORMAT, v: 1, name: 'X', doc })), { existingIds: () => false, sources: undefined });
    expect(c.doc).not.toBeNull();
    expect(c.issues.some((i) => i.severity === 'warning' && i.path.endsWith('.type'))).toBe(true);
  });

  it('warns about widgets whose source is missing on this server', () => {
    const doc = buildFromTemplate('main-overview');
    const issues = serverChecks(doc, []);
    // with an empty source list every widget with a source is unavailable
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((i) => i.severity === 'warning' && i.path.startsWith('doc.sections['))).toBe(true);
  });
});

describe('import checks against this server (§12.2)', () => {
  const OK_SOURCES = ['net.ifaces', 'net.conns', 'docker.api'].map((id) => ({ id, state: 'ok' as const, label: id, group: 'test', since: 0 }));
  const iface = (name: string) => ({ name, kind: 'physical', rx: 0, tx: 0 });
  const payloads: Record<string, unknown> = {
    net: { main: 'eth0', ifaces: [iface('eth0'), iface('br0')], veth: { count: 0, rx: null, tx: null }, serverIp: null },
    docker: { containers: [{ name: 'plex' }, { name: 'nextcloud' }] },
  };
  const latest = <T,>(topic: string) => payloads[topic] as T | undefined;
  const widget = (type: string, settings: Record<string, unknown>) => ({ kind: 'widget' as const, id: 'w_000000000000000000000001', type, title: null, settings });

  it('warns about a named interface that does not exist and points at the setting', () => {
    const issues = liveWidgetChecks(widget('net.throughput', { iface: 'bond0' }), 'sections[0].items[2]', { sources: OK_SOURCES, latest });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning', path: 'sections[0].items[2].settings.iface', message: LIVE_MSG.missingOne });
    expect(issues[0].args).toMatchObject({ value: 'bond0' });
    expect(liveWidgetChecks(widget('net.throughput', { iface: 'br0' }), 'p', { sources: OK_SOURCES, latest })).toEqual([]);
    expect(liveWidgetChecks(widget('net.throughput', { iface: 'auto' }), 'p', { sources: OK_SOURCES, latest })).toEqual([]);
  });

  it('skips the instance check while the payload is not there (no false warning)', () => {
    expect(liveWidgetChecks(widget('net.throughput', { iface: 'bond0' }), 'p', { sources: OK_SOURCES, latest: () => undefined })).toEqual([]);
  });

  it('reports each missing entry of a multi selection', () => {
    const issues = liveWidgetChecks(widget('dkr.status', { pick: 'selected', containers: ['plex', 'gitea', 'jellyfin'] }), 'p', { sources: OK_SOURCES, latest });
    const missing = issues.filter((i) => i.message === LIVE_MSG.missingMany).map((i) => i.args?.value);
    expect(missing).toEqual(['gitea', 'jellyfin']);
  });

  it('collects the topics the checks need and refreshes the issues of an open review', async () => {
    const doc = buildFromTemplate('blank');
    doc.sections[0].items.push(widget('net.throughput', { iface: 'bond0' }));
    expect(liveTopics(doc)).toContain('net');
    const text = JSON.stringify(buildExport('Net', doc, { appVersion: 'test' }));
    const c = await readImportFile(fileOf(text), { existingIds: () => false, sources: OK_SOURCES });
    // getLatest is mocked empty: nothing known yet
    expect(c.issues.some((i) => i.message === LIVE_MSG.missingOne)).toBe(false);
    const next = refreshLiveChecks(c, OK_SOURCES, latest);
    expect(next).not.toBe(c);
    expect(next.issues.filter((i) => i.message === LIVE_MSG.missingOne).map((i) => i.path)).toEqual(['doc.sections[0].items[0].settings.iface']);
    // unchanged inputs keep the object (safe in a state setter)
    expect(refreshLiveChecks(next, OK_SOURCES, latest)).toBe(next);
  });

  it('marks widgets without a source through the extraChecks hook', async () => {
    const doc = buildFromTemplate('main-overview');
    const c = await readImportFile(fileOf(JSON.stringify(buildExport('M', doc, { appVersion: 'test' }))), { existingIds: () => false, sources: [] });
    const unavailable = c.issues.filter((i) => i.message === LIVE_MSG.unavailable);
    expect(unavailable.length).toBeGreaterThan(0);
    expect(unavailable.every((i) => i.path.startsWith('doc.sections['))).toBe(true);
  });
});

describe('recently deleted', () => {
  it('labels the remaining retention time', () => {
    const now = 1_000_000_000;
    expect(purgeLabel(now + 6.5 * 86_400_000, now)).toBe('removed in 7 days');
    expect(purgeLabel(now + 2 * 86_400_000, now)).toBe('removed in 2 days');
    expect(purgeLabel(now + 3_600_000, now)).toBe('removed within a day');
  });

  it('renders nothing without deleted dashboards and a collapsed toggle with the count otherwise', () => {
    expect(renderToStaticMarkup(createElement(RecentlyDeleted, { items: [] }))).toBe('');
    const now = Date.now();
    const item = { id: 'd_000000000000000000000009', name: 'Old wall', isDefault: false, savedRev: 1, draftRev: 0, hasDraft: false, created: now, savedAt: now, draftAt: null, template: null, widgets: 4, deletedAt: now - 60_000, purgeAt: now + 7 * 86_400_000 };
    const html = renderToStaticMarkup(createElement(RecentlyDeleted, { items: [item], now }));
    expect(html).toContain('Recently deleted');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('Old wall');
  });
});

describe('availability of documents', () => {
  it('is "checking" until the source list answered', () => {
    const doc = buildFromTemplate('main-overview');
    expect(docAvailability(doc, undefined).ready).toBe(false);
    const a = docAvailability(doc, []);
    expect(a.ready).toBe(true);
    expect(a.unavailable.size).toBeGreaterThan(0);
  });
});

describe('Blueprint', () => {
  it('draws one block per visible widget of the desktop layout in the dashboard colours', () => {
    for (const tp of TEMPLATES) {
      const html = renderToStaticMarkup(createElement(Blueprint, { doc: tp.doc }));
      const blocks = (html.match(/class="cd-bp-b"/g) ?? []).length;
      const spacers = allWidgets(tp.doc).filter((w) => w.type === 'gen.spacer').length;
      const sections = tp.doc.sections.filter((s) => s.headerStyle !== 'hidden' && s.title !== '' && s.items.length).length;
      expect(blocks).toBe(allWidgets(tp.doc).length - spacers + sections);
      expect(html).toContain('--bp-panel');
      expect(html).not.toContain('var(--cc-');
    }
  });

  it('hatches unavailable widgets', () => {
    const doc = buildFromTemplate('main-overview');
    const ids = new Set(allWidgets(doc).slice(0, 2).map((w) => w.id));
    const html = renderToStaticMarkup(createElement(Blueprint, { doc, unavailable: ids }));
    expect((html.match(/data-k="na"/g) ?? []).length).toBe(2);
  });
});

describe('view mode helpers', () => {
  it('shows the range switch only when a widget follows the dashboard range', () => {
    const doc = buildFromTemplate('main-overview');
    expect(followsDashboardRange(doc)).toBe(true);
    const plain: DashboardDoc = { ...doc, sections: [{ ...doc.sections[0], items: [] }] };
    expect(followsDashboardRange(plain)).toBe(false);
    // a widget with a fixed range does not follow
    const w = allWidgets(doc).find((x) => getWidgetType(x.type)?.ranges?.length);
    expect(w).toBeDefined();
  });

  it('ignores range settings that do not apply to the shown variant (R2)', () => {
    const doc = buildFromTemplate('minimal');
    const shows = allWidgets(doc).some((w) => {
      const def = getWidgetType(w.type);
      const sd = def?.settings.find((x) => x.control.kind === 'range');
      const variant = w.variant ?? def?.variants[0]?.value ?? '';
      return !!sd && (!sd.when || sd.when({ ...Object.fromEntries(def!.settings.map((x) => [x.key, x.default])), ...w.settings }, variant));
    });
    expect(followsDashboardRange(doc)).toBe(shows);
  });

  it('parses only known ranges', () => {
    expect(parseRange('6h')).toBe('6h');
    expect(parseRange('2h')).toBeNull();
    expect(parseRange(null)).toBeNull();
  });
});

describe('urls and sizes', () => {
  it('builds the query-parameter routes of §2.2', () => {
    expect(allUrl()).toBe('/dashboards?view=all');
    expect(viewUrl('d_1')).toBe('/dashboards?d=d_1');
    expect(viewUrl('d_1', '7d')).toBe('/dashboards?d=d_1&range=7d');
    expect(editUrl('d_1')).toBe('/dashboards?d=d_1&mode=edit');
    expect(presentUrl('d_1', { rotate: true })).toBe('/dashboards?d=d_1&present=1&rotate=1');
  });

  it('formats KiB with one decimal below 100', () => {
    expect(formatKiB(18.4 * 1024)).toMatch(/^18[.,]4 KiB$/);
    expect(formatKiB(200 * 1024)).toBe('200 KiB');
  });
});
