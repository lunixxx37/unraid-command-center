import { describe, expect, it } from 'vitest';
import { chooseDevice } from '../device';

describe('chooseDevice (§4, §9.1)', () => {
  it('maps logical widths to devices on the first measurement', () => {
    expect(chooseDevice(1400)).toBe('desktop');
    expect(chooseDevice(1024)).toBe('desktop');
    expect(chooseDevice(1023)).toBe('tablet');
    expect(chooseDevice(640)).toBe('tablet');
    expect(chooseDevice(639)).toBe('mobile');
    expect(chooseDevice(390, null)).toBe('mobile');
  });

  it('goes down only 16 px below a breakpoint', () => {
    expect(chooseDevice(1010, 'desktop')).toBe('desktop');
    expect(chooseDevice(1008, 'desktop')).toBe('desktop');
    expect(chooseDevice(1007, 'desktop')).toBe('tablet');
    expect(chooseDevice(630, 'tablet')).toBe('tablet');
    expect(chooseDevice(623, 'tablet')).toBe('mobile');
    // a large jump skips a device
    expect(chooseDevice(500, 'desktop')).toBe('mobile');
  });

  it('goes up at the breakpoint', () => {
    expect(chooseDevice(1023, 'tablet')).toBe('tablet');
    expect(chooseDevice(1024, 'tablet')).toBe('desktop');
    expect(chooseDevice(639, 'mobile')).toBe('mobile');
    expect(chooseDevice(640, 'mobile')).toBe('tablet');
    expect(chooseDevice(1100, 'mobile')).toBe('desktop');
  });

  it('is stable between the thresholds (a scrollbar cannot flip it)', () => {
    let d = chooseDevice(1030);
    for (const w of [1030, 1015, 1030, 1012, 1009]) d = chooseDevice(w, d);
    expect(d).toBe('desktop');
    d = chooseDevice(1000);
    for (const w of [1000, 1020, 1010, 1023]) d = chooseDevice(w, d);
    expect(d).toBe('tablet');
  });

  it('keeps the previous device for unusable widths', () => {
    expect(chooseDevice(0, 'tablet')).toBe('tablet');
    expect(chooseDevice(Number.NaN)).toBe('desktop');
  });
});
