// @vitest-environment jsdom
// Latency chart y axis (product video, Network page): when the sticky maximum jumped from 100 to 500 ms, "100 ms" sat
// on top of "200 ms" and the axis read 500, 400, 300, 100, 200 for many seconds. ECharts moves an axis label that
// exists before and after a rescale from its old place with the update transition, which on a live chart was the
// 10 s data interval (restarted by every re-render); new labels appear in place. Also, a power-of-ten maximum gave
// the ticks 0, 30, 60, 90, 100 with a squeezed top label.
import { beforeAll, describe, expect, it } from 'vitest';
import { SVGRenderer } from 'echarts/renderers';
import { echarts, niceMax, tsTransition, yStep, Y_AXIS_SETTLE } from '../charts';

echarts.use([SVGRenderer]);
// jsdom has no canvas: zrender then estimates text widths (without a "not implemented" log per label)
beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

describe('yStep', () => {
  it('splits the sticky maxima into 4 or 5 even steps', () => {
    expect(yStep(100)).toBe(25);
    expect(yStep(500)).toBe(100);
    expect(yStep(250)).toBe(50);
    expect(yStep(200)).toBe(50);
    expect(yStep(1)).toBe(0.25);
    for (let e = -3; e <= 9; e++)
      for (const m of [1, 2, 2.5, 5]) {
        const top = niceMax(m * Math.pow(10, e));
        const step = yStep(top);
        expect(step, `top ${top}`).toBeDefined();
        const n = top / step!;
        expect(Math.abs(n - Math.round(n)), `top ${top}`).toBeLessThan(1e-9);
        expect([4, 5]).toContain(Math.round(n));
      }
  });
  it('takes a 2.5 step only where the label format shows it (else 5 steps of 2)', () => {
    const oneDecimal = (v: number) => v.toFixed(1);
    expect(yStep(1, oneDecimal)).toBe(0.2);
    expect(yStep(10, oneDecimal)).toBe(2.5);
    expect(yStep(100, (v) => `${Math.round(v)}`)).toBe(25);
    expect(yStep(10, (v) => `${Math.round(v)}`)).toBe(2);
    expect(yStep(500, oneDecimal)).toBe(100);
  });
  it('leaves other maxima and invalid input to ECharts', () => {
    expect(yStep(937)).toBeUndefined();
    expect(yStep(0)).toBeUndefined();
    expect(yStep(-5)).toBeUndefined();
    expect(yStep(Number.NaN)).toBeUndefined();
    expect(yStep(Number.POSITIVE_INFINITY)).toBeUndefined();
  });
});

describe('tsTransition', () => {
  it('glides over the data interval on a live chart', () => {
    expect(tsTransition(true, false, 10000, false)).toEqual({ animationDurationUpdate: 10000, animationEasingUpdate: 'linear' });
  });
  it('settles quickly while the y scale changes', () => {
    expect(tsTransition(true, false, 10000, true)).toEqual({ animationDurationUpdate: 300, animationEasingUpdate: 'cubicOut' });
  });
  it('keeps the short transition for historical charts and reduced motion', () => {
    expect(tsTransition(false, false, 10000, false)).toEqual({ animationDurationUpdate: 300, animationEasingUpdate: 'cubicOut' });
    expect(tsTransition(true, true, 10000, false).animationDurationUpdate).toBe(300);
  });
});

/** Rescales a live-style chart from 100 to 500 and returns the y labels and the transition time of "100 ms". */
function rescale(yAxisExtra: Record<string, unknown>) {
  const el = document.createElement('div');
  const c = echarts.init(el, undefined, { renderer: 'svg', width: 400, height: 200 });
  const option = (top: number) => ({
    animation: true,
    ...tsTransition(true, false, 10000, false),
    grid: { left: 8, right: 12, top: 14, bottom: 4, containLabel: true },
    xAxis: { type: 'value', min: 0, max: 10 },
    yAxis: { type: 'value', min: 0, max: top, splitNumber: 4, interval: yStep(top), ...yAxisExtra, axisLabel: { formatter: (v: number) => `${v} ms` } },
    series: [{ type: 'line', data: [[0, 60], [10, 80]] }],
  });
  c.setOption(option(100));
  c.setOption(option(500));
  const model = (c as unknown as { getModel(): { getComponent(t: string): { axis: { scale: { getTicks(): { value: number }[] } } } } }).getModel();
  const ticks = model.getComponent('yAxis').axis.scale.getTicks().map((t) => t.value);
  let ms = 0;
  for (const root of c.getZr().storage.getRoots())
    root.traverse((x) => {
      if ((x as { anid?: string }).anid === 'label_100') ms = Math.max(ms, ...x.animators.map((a) => a.getMaxTime()));
    });
  c.dispose();
  return { ticks, ms };
}

describe('y axis rescale in ECharts', () => {
  it('reproduces the crawl: a surviving label takes the 10 s live glide', () => {
    expect(rescale({}).ms).toBe(10000);
  });
  it('moves the surviving label within 300 ms with Y_AXIS_SETTLE', () => {
    const r = rescale({ ...Y_AXIS_SETTLE });
    expect(r.ms).toBeGreaterThan(0);
    expect(r.ms).toBeLessThanOrEqual(300);
    expect(r.ticks).toEqual([0, 100, 200, 300, 400, 500]);
  });
});
