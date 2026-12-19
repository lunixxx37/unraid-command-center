// @vitest-environment jsdom
// StatLayout label placement (QA, NOC template): the label row is only shown where it fits above the value and the
// sub-line; otherwise the label moves into the sub-line (foldLabel="sub") or to the end of the value row, so it is
// never drawn over the value.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { StatLayout, SubLine } from '../common/values';

/** Layout stub: content height of the layout root, natural heights of label row (16), value (41), sub-line (16). */
let bodyH = 0;
const desc = {
  clientHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight'),
  offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
};

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.className.startsWith('@container') ? bodyH : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      const c = this.className;
      if (c.includes('col-span-full flex')) return this.childElementCount ? 16 : 0;
      if (c.includes('self-end')) return 41;
      if (c.includes('col-span-full mt-1')) return this.childElementCount ? 16 : 0;
      return 0;
    },
  });
});
afterAll(() => {
  for (const [k, d] of Object.entries(desc)) if (d) Object.defineProperty(HTMLElement.prototype, k, d);
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;
function cleanup() {
  const r = root;
  if (r) act(() => r.unmount());
  host?.remove();
  root = null;
  host = null;
}
afterEach(cleanup);

function render(h: number, foldLabel: 'sub' | 'value', withSub = true) {
  bodyH = h;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      createElement(StatLayout, {
        label: 'ETH0',
        foldLabel,
        value: createElement('span', { className: 'v' }, '18.3 kbit/s'),
        sub: withSub ? createElement(SubLine, { parts: ['Peak 2 Mbit/s'] }) : undefined,
      }),
    ),
  );
  const rowLabel = host.querySelector('.col-span-full.flex .label-micro');
  const valueLabel = host.querySelector('.self-end .label-micro');
  const sub = host.querySelector('.col-span-full.mt-1')?.textContent ?? '';
  return { rowLabel: rowLabel?.textContent ?? null, valueLabel: valueLabel?.textContent ?? null, sub };
}

describe('StatLayout label placement', () => {
  it('keeps the label row where it fits (and when unmeasured)', () => {
    expect(render(80, 'sub')).toEqual({ rowLabel: 'ETH0', valueLabel: null, sub: 'Peak 2 Mbit/s' });
    cleanup();
    expect(render(0, 'sub').rowLabel).toBe('ETH0');
  });
  it('folds the label into the sub-line when the row does not fit above value and sub-line', () => {
    // 16 + 41 + 16 = 73 px > 70 px
    expect(render(70, 'sub')).toEqual({ rowLabel: null, valueLabel: null, sub: 'ETH0 · Peak 2 Mbit/s' });
  });
  it('puts the label at the end of the value row by default or without a sub-line', () => {
    expect(render(70, 'value')).toEqual({ rowLabel: null, valueLabel: 'ETH0', sub: 'Peak 2 Mbit/s' });
    cleanup();
    expect(render(50, 'sub', false)).toMatchObject({ rowLabel: null, valueLabel: 'ETH0' });
  });
});
