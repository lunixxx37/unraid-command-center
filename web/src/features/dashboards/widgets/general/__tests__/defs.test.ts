// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Availability, AvailabilityInput } from '../../types';
import { GENERAL_WIDGETS } from '../index';
import { isoWeek } from '../ClockDate';
import { MarkdownView } from '../MarkdownView';
import { metricOf, METRIC_IDS } from '../InfoCard';
import { cssColor } from '../runtime';
import { checkDefs, checkTemplates } from './defsCheck';

const TYPES = ['gen.text', 'gen.markdown', 'gen.clock', 'gen.date', 'gen.header', 'gen.divider', 'gen.spacer', 'gen.status', 'gen.info'];
const byType = (t: string) => GENERAL_WIDGETS.find((w) => w.type === t)!;

describe('General widget definitions (§7.10)', () => {
  it('follow the catalogue and the definition rules', () => {
    checkDefs(GENERAL_WIDGETS, 'general', TYPES);
  });

  it('match the variant ids and setting keys of the templates', () => {
    expect(checkTemplates(GENERAL_WIDGETS)).toBeGreaterThanOrEqual(4);
  });

  it('uses the variant ids MODEL relies on', () => {
    expect(byType('gen.clock').variants.map((v) => v.value)).toEqual(['digital', 'with-seconds', 'with-date']);
    expect(byType('gen.status').variants.map((v) => v.value)).toEqual(['dot-with-label', 'pill', 'tile']);
    expect(byType('gen.header').variants.map((v) => v.value)).toContain('title-with-host-name-and-system-status');
    expect(byType('gen.divider').variants.map((v) => v.value)).toContain('vertical');
  });

  it('only the layout helpers are bare; General widgets hide the header by default', () => {
    for (const d of GENERAL_WIDGETS) expect(d.headerDefault, d.type).toBe('hidden');
    expect(GENERAL_WIDGETS.filter((d) => d.bare).map((d) => d.type).sort()).toEqual(['gen.divider', 'gen.header', 'gen.markdown', 'gen.spacer', 'gen.text']);
  });

  it('every Information Card metric resolves', () => {
    for (const id of METRIC_IDS) expect(metricOf(id).id).toBe(id);
    expect(metricOf('nonsense').id).toBe('cpu');
  });
});

describe('availability of Status Indicator and Information Card', () => {
  const input = (settings: Record<string, unknown>, sources: AvailabilityInput['sources']): AvailabilityInput => ({ sources, latest: () => undefined, settings, variant: 'tile' });
  const run = (type: string, settings: Record<string, unknown>, sources: AvailabilityInput['sources']): Availability => byType(type).availability!(input(settings, sources))!;

  it('system status and data sources are always available', () => {
    expect(run('gen.status', { subject: 'system' }, []).state).toBe('available');
    expect(run('gen.status', { subject: 'source', source: 'x' }, []).state).toBe('available');
  });
  it('follows the source of the subject', () => {
    expect(run('gen.status', { subject: 'container' }, [{ id: 'docker.api', state: 'unavailable', label: 'Docker', reason: 'No socket.' }])).toEqual({ state: 'unavailable', reason: 'No socket.' });
    expect(run('gen.status', { subject: 'ping' }, [{ id: 'net.ping', state: 'pending', label: 'Ping' }]).state).toBe('checking');
    expect(run('gen.info', { metric: 'cpu-power' }, [{ id: 'power.rapl', state: 'ok', label: 'RAPL' }]).state).toBe('available');
    expect(run('gen.info', { metric: 'static' }, []).state).toBe('available');
  });
});

describe('Markdown rendering (G10)', () => {
  const html = (src: string, navigable = true) => renderToStaticMarkup(createElement(MarkdownView, { source: src, navigable }));

  it('renders safe links with target and rel, only where navigable', () => {
    const out = html('[docs](https://example.org/a?b=1)');
    expect(out).toContain('href="https://example.org/a?b=1"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
    const inert = html('[docs](https://example.org/)', false);
    expect(inert).not.toContain('<a');
    expect(inert).not.toContain('href');
    expect(inert).toContain('docs');
  });

  it('never renders HTML, scripts or other schemes', () => {
    const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](data:text/html,hi)');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('href');
    expect(out).toContain('&lt;script&gt;');
    expect(out).toContain('x (javascript:alert(1))');
  });

  it('renders the supported blocks', () => {
    const out = html('# Head\n\n**bold** _it_ `code`\n\n- a\n- b\n\n1. one\n\n---\n\n```\nx < y\n```');
    expect(out).toContain('<h1');
    expect(out).toContain('<strong');
    expect(out).toContain('<em');
    expect(out).toContain('<code');
    expect(out).toContain('<ul');
    expect(out).toContain('<ol');
    expect(out).toContain('<hr');
    expect(out).toContain('x &lt; y');
  });
});

describe('helpers', () => {
  it('computes ISO calendar weeks', () => {
    expect(isoWeek(2026, 12, 19)).toBe(51);
    expect(isoWeek(2021, 1, 3)).toBe(53);
    expect(isoWeek(2021, 1, 4)).toBe(1);
    expect(isoWeek(2024, 12, 30)).toBe(1);
  });

  it('maps stored colour values to theme variables', () => {
    expect(cssColor('role:border', 'x')).toBe('var(--cc-line-1)');
    expect(cssColor('series:4', 'x')).toBe('var(--cc-series-4)');
    expect(cssColor('rgb(1 2 3)', 'x')).toBe('rgb(1, 2, 3)');
    expect(cssColor('url(evil)', 'x')).toBe('x');
    expect(cssColor('role:nope', 'x')).toBe('x');
    expect(cssColor(undefined, 'x')).toBe('x');
  });
});