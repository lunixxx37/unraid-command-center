import * as lucide from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { newDoc, newWidget } from '../defaults';
import { CURATED_ICONS, iconComponentName } from '../icons';
import { ID_RE } from '../ids';
import { findRejectedLinks, inlineText, safeHref, tokenizeMarkdown, type MdBlock, type MdInline } from '../markdown';
import { cloneItemsWithLayouts, cloneSection, remapIds, remapRotation } from '../remap';
import { itemIds } from '../traverse';
import type { DashboardDoc, GroupItem, WidgetItem } from '../types';

describe('markdown tokenizer', () => {
  const para = (src: string): MdInline[] => {
    const b = tokenizeMarkdown(src)[0];
    if (b.kind !== 'paragraph') throw new Error('not a paragraph');
    return b.children;
  };

  it('parses blocks', () => {
    const blocks = tokenizeMarkdown('# Title\n\nText line\nsecond\n\n- a\n- b\n\n1. one\n2. two\n\n---\n\n```js\n<script>x</script>\n```');
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'list', 'list', 'hr', 'code']);
    expect(blocks[0]).toEqual({ kind: 'heading', level: 1, children: [{ kind: 'text', text: 'Title' }] });
    expect((blocks[2] as Extract<MdBlock, { kind: 'list' }>).ordered).toBe(false);
    expect((blocks[3] as Extract<MdBlock, { kind: 'list' }>).start).toBe(1);
    expect(blocks[5]).toEqual({ kind: 'code', text: '<script>x</script>', lang: 'js' });
  });

  it('parses emphasis, code and links', () => {
    expect(para('**bold** and *it* and `co*de*`')).toEqual([
      { kind: 'strong', children: [{ kind: 'text', text: 'bold' }] },
      { kind: 'text', text: ' and ' },
      { kind: 'em', children: [{ kind: 'text', text: 'it' }] },
      { kind: 'text', text: ' and ' },
      { kind: 'code', text: 'co*de*' },
    ]);
    expect(para('[Docs](https://example.org/a?b=1)')).toEqual([{ kind: 'link', href: 'https://example.org/a?b=1', children: [{ kind: 'text', text: 'Docs' }] }]);
    expect(para('[Mail](mailto:ops@example.org)')[0]).toMatchObject({ kind: 'link', href: 'mailto:ops@example.org' });
    expect(para('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }]);
    expect(para('\\*literal\\*')).toEqual([{ kind: 'text', text: '*literal*' }]);
  });

  it('allows only http, https and mailto links', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', 'vbscript:x', '/relative', 'relative', '//evil.example', 'file:///etc/passwd', 'java\nscript:alert(1)', 'https://']) {
      expect(safeHref(bad), bad).toBeNull();
    }
    expect(safeHref(' https://example.org ')).toBe('https://example.org/');
    expect(para('[click](javascript:alert(1))')).toEqual([{ kind: 'text', text: 'click (javascript:alert(1))' }]);
    expect(para('[wiki](https://en.wikipedia.org/wiki/Foo_(bar))')[0]).toMatchObject({ kind: 'link', href: 'https://en.wikipedia.org/wiki/Foo_(bar)' });
    expect(inlineText(para('[x](data:text/html,hi)'))).toBe('x (data:text/html,hi)');
    expect(findRejectedLinks('[a](https://ok.example) [b](javascript:x) `[c](javascript:y)`')).toEqual(['javascript:x']);
  });

  it('keeps HTML and images as text', () => {
    const src = '<img src=x onerror=alert(1)> ![alt](https://example.org/i.png) <script>alert(1)</script>';
    const text = inlineText(para(src));
    expect(text).toContain('<img src=x onerror=alert(1)>');
    expect(text).toContain('<script>alert(1)</script>');
    // the image syntax degrades to "!" + a normal (safe) link, never an image node
    const kinds = JSON.stringify(tokenizeMarkdown(src));
    expect(kinds).not.toContain('"image"');
  });

  it('is fast on pathological input', () => {
    const t0 = Date.now();
    tokenizeMarkdown('*a '.repeat(1500) + '['.repeat(1000) + '_'.repeat(1000) + '**'.repeat(1000));
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

function docWithGroup(): DashboardDoc {
  const d = newDoc();
  const a = newWidget('sys.cpu');
  const b = newWidget('sys.ram');
  const c = newWidget('net.history');
  c.link = { dashboard: 'd_' + '1'.repeat(24) };
  const g: GroupItem = { kind: 'group', id: 'g_' + 'a'.repeat(24), members: [a, b] };
  d.sections[0].items.push(g, c);
  d.layouts.desktop = { [g.id]: { x: 0, y: 0, w: 6, h: 2 }, [a.id]: { x: 0, y: 0, w: 3, h: 2 }, [b.id]: { x: 3, y: 0, w: 3, h: 2 }, [c.id]: { x: 6, y: 0, w: 6, h: 4 } };
  d.layouts.mobile = { [g.id]: { x: 0, y: 0, w: 4, h: 4 }, [a.id]: { x: 0, y: 0, w: 4, h: 2 }, [b.id]: { x: 0, y: 2, w: 4, h: 2 }, [c.id]: { x: 0, y: 4, w: 4, h: 4, hidden: true } };
  return d;
}

describe('remap', () => {
  it('gives every item and section a new id and re-keys all layouts', () => {
    const d = docWithGroup();
    const { doc, ids } = remapIds(d, { selfId: 'd_' + '1'.repeat(24), newSelfId: 'd_' + '2'.repeat(24) });
    const before = itemIds(d);
    const after = itemIds(doc);
    expect(after.size).toBe(before.size);
    for (const id of after) {
      expect(before.has(id)).toBe(false);
      expect(id).toMatch(ID_RE);
      expect(doc.layouts.desktop[id]).toBeDefined();
      expect(doc.layouts.mobile?.[id]).toBeDefined();
    }
    expect(doc.sections[0].id).not.toBe(d.sections[0].id);
    expect(doc.layouts.tablet).toBeNull();
    expect(ids.size).toBe(before.size + 1);
    // group membership kept, link to the copied dashboard follows the copy
    const g = doc.sections[0].items[0] as GroupItem;
    expect(g.members).toHaveLength(2);
    expect((doc.sections[0].items[1] as WidgetItem).link).toEqual({ dashboard: 'd_' + '2'.repeat(24) });
    expect(doc.layouts.mobile?.[ids.get((d.sections[0].items[1] as WidgetItem).id)!]?.hidden).toBe(true);
    // the source is untouched
    expect(itemIds(d)).toEqual(before);
  });

  it('falls back to the default area for unresolvable link targets', () => {
    const { doc } = remapIds(docWithGroup(), { dashboardExists: () => false });
    expect((doc.sections[0].items[1] as WidgetItem).link).toBe('default');
  });

  it('copies items with their layouts (paste, duplicate)', () => {
    const d = docWithGroup();
    const { items, layouts, ids } = cloneItemsWithLayouts([d.sections[0].items[0]], d.layouts);
    expect(items[0].id).not.toBe(d.sections[0].items[0].id);
    expect(Object.keys(layouts.desktop ?? {})).toHaveLength(3);
    expect(layouts.tablet).toBeUndefined();
    expect(ids.size).toBe(3);
  });

  it('copies sections', () => {
    const d = docWithGroup();
    const { section, layouts } = cloneSection(d.sections[0], d.layouts);
    expect(section.id).not.toBe(d.sections[0].id);
    expect(Object.keys(layouts.desktop ?? {})).toHaveLength(4);
  });

  it('remaps rotation lists', () => {
    expect(remapRotation(['d_a', 'd_b'], new Map([['d_a', 'd_c']]))).toEqual(['d_c', 'd_b']);
  });
});

describe('curated icons', () => {
  it('about 120 unique names that exist in lucide-react', () => {
    expect(CURATED_ICONS.length).toBeGreaterThanOrEqual(110);
    expect(new Set(CURATED_ICONS).size).toBe(CURATED_ICONS.length);
    const exports = lucide as unknown as Record<string, unknown>;
    for (const name of CURATED_ICONS) expect(exports[iconComponentName(name)], name).toBeDefined();
  });
});
