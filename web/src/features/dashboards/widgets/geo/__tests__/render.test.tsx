// @vitest-environment jsdom
// Smoke test: every W-SEC widget mounts in every variant at its minimum and default size before data arrived
// (skeleton state), in edit mode (not interactive, not navigable) and in view mode, without throwing.
import { describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { GEO_SECURITY_WIDGETS } from '../index';
import { DOCKER_WIDGETS } from '../../docker';
import { defaultsOf } from './checkDefs';
import type { WidgetType } from '../../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

function mount(def: WidgetType, variant: string, w: number, h: number, interactive: boolean) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  const C = def.Component;
  act(() => {
    root.render(
      <MemoryRouter>
        <C
          item={{ kind: 'widget', id: 'w_test', type: def.type, title: null, settings: {} }}
          settings={defaultsOf(def)}
          variant={variant}
          range="24h"
          rangeAdjusted={false}
          interactive={interactive}
          navigable={interactive}
          size={{ w, h, cols: 12 }}
          device="desktop"
          availability={{ state: 'available' }}
          setHeaderExtra={() => {}}
          setLive={() => {}}
        />
      </MemoryRouter>,
    );
  });
  const html = el.innerHTML;
  act(() => root.unmount());
  el.remove();
  return html;
}

describe('W-SEC widgets mount', () => {
  for (const def of [...GEO_SECURITY_WIDGETS, ...DOCKER_WIDGETS])
    it(def.type, () => {
      for (const v of def.variants)
        for (const [w, h] of [
          [def.size.minW, def.size.minH],
          [def.size.w, def.size.h],
        ])
          for (const interactive of [false, true]) expect(typeof mount(def, v.value, w, h, interactive)).toBe('string');
    });
});
