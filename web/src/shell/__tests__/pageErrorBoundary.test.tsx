// @vitest-environment jsdom
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageErrorBoundary } from '../PageErrorBoundary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let broken = true;
/** Fails like a chart does: in an effect, after the first render. */
function Page() {
  useEffect(() => {
    if (broken) throw new Error('id duplicates: sdw');
  }, []);
  return <p>page content</p>;
}

describe('PageErrorBoundary', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    broken = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() =>
      root.render(
        <MemoryRouter>
          <nav>navigation</nav>
          <PageErrorBoundary>
            <Page />
          </PageErrorBoundary>
        </MemoryRouter>,
      ),
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
  });

  it('shows the error in place of the page and keeps the shell', () => {
    expect(host.textContent).toContain('navigation');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('id duplicates: sdw');
    expect(host.textContent).not.toContain('page content');
  });
  it('Retry draws the page again', () => {
    broken = false;
    act(() => host.querySelector<HTMLButtonElement>('[role=alert] button')!.click());
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(host.textContent).toContain('page content');
  });
});
