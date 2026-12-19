import { describe, expect, it } from 'vitest';
import { historyKey, isHistoryKey } from '../history';
import { intervalMs } from '../throttle';

describe('history key rule', () => {
  it('accepts ASCII keys', () => {
    expect(isHistoryKey('cpu.total')).toBe(true);
    expect(isHistoryKey('cpu.owner.VM Arch')).toBe(true);
    expect(isHistoryKey('gpu.eng.Render/3D')).toBe(true);
  });
  it('rejects names the server would drop', () => {
    expect(isHistoryKey('ctr.B\u00fccher.cpu')).toBe(false);
    expect(isHistoryKey('ctr.a,b.cpu')).toBe(false);
    expect(isHistoryKey('vm.(x).cpu')).toBe(false);
    expect(isHistoryKey('')).toBe(false);
    expect(isHistoryKey('x'.repeat(121))).toBe(false);
  });
  it('builds keys or null', () => {
    expect(historyKey('ctr.', 'plex', '.cpu')).toBe('ctr.plex.cpu');
    expect(historyKey('ctr.', 'M\u00e4dchen', '.cpu')).toBeNull();
  });
});

describe('interval setting', () => {
  it('parses stored values', () => {
    expect(intervalMs('live')).toBe(0);
    expect(intervalMs('10s')).toBe(10_000);
    expect(intervalMs('60s')).toBe(60_000);
    expect(intervalMs(undefined)).toBe(0);
    expect(intervalMs('nonsense')).toBe(0);
  });
});
