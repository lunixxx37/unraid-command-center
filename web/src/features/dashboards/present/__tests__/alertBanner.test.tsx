// @vitest-environment jsdom
// Critical alert banner of presentation mode: the subject is not repeated when the title already names it
// ("Container crashed: cool_wright cool_wright"), but still shown when it adds something.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Alert } from '@/shell/types';
import { AlertBanner, alertBannerSubject } from '../overlays';

const alert = (p: Partial<Alert>): Alert => ({ id: 1, rule_id: 'crash', subject: null, level: 'crit', title: '', detail: null, value: null, started: Date.now() - 60_000, ended: null, acked: null, archived: null, notified: null, ...p });

describe('alertBannerSubject', () => {
  it('drops a subject the title already contains', () => {
    expect(alertBannerSubject(alert({ title: 'Container crashed: cool_wright', subject: 'cool_wright' }))).toBeNull();
    expect(alertBannerSubject(alert({ title: 'SMART: disk3', subject: 'disk3' }))).toBeNull();
    // case does not matter ("parity" / "Parity check reports errors")
    expect(alertBannerSubject(alert({ title: 'Parity check reports errors', subject: 'parity' }))).toBeNull();
  });

  it('keeps a subject that adds information', () => {
    expect(alertBannerSubject(alert({ title: 'Login from a public address', subject: '203.0.113.7' }))).toBe('203.0.113.7');
    expect(alertBannerSubject(alert({ title: 'Disk 3 failed', subject: 'sdc' }))).toBe('sdc');
  });

  it('returns null without a subject', () => {
    expect(alertBannerSubject(alert({ title: 'Outage', subject: null }))).toBeNull();
    expect(alertBannerSubject(alert({ title: 'Outage', subject: '  ' }))).toBeNull();
  });
});

describe('AlertBanner', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeAll(() => {
    (globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const mount = (alerts: Alert[]) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(<AlertBanner alerts={alerts} />));
    return host.querySelector('.cd-pr-alert') as HTMLElement;
  };

  it('names the crashed container once', () => {
    const el = mount([alert({ title: 'Container crashed: cool_wright', subject: 'cool_wright' }), alert({ id: 2, title: 'SMART: disk3', subject: 'disk3' })]);
    expect(el.querySelector('.cd-pr-alert-title')?.textContent).toBe('Container crashed: cool_wright');
    expect(el.querySelector('.cd-pr-alert-sub')).toBeNull();
    expect(el.textContent?.match(/cool_wright/g)).toHaveLength(1);
    expect(el.querySelector('.cd-pr-alert-more')?.textContent).toBe('+1 more critical alert');
  });

  it('still shows a subject the title does not contain', () => {
    const el = mount([alert({ title: 'Disk 3 failed', subject: 'sdc' })]);
    expect(el.querySelector('.cd-pr-alert-sub')?.textContent).toBe('sdc');
  });
});
