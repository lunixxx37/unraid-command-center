import { describe, expect, it } from 'vitest';
import { worstStatus } from '../status';

describe('worstStatus', () => {
  it('orders crit > warn > ok and ignores neutral tones', () => {
    expect(worstStatus([])).toBe(null);
    expect(worstStatus(['ok', 'off', 'na'])).toBe('ok');
    expect(worstStatus(['off', 'warn', 'ok'])).toBe('warn');
    expect(worstStatus(['warn', 'crit', 'ok'])).toBe('crit');
    expect(worstStatus(['info'])).toBe('ok');
  });
});
