// Recurring tasks with backoff on errors and a dynamic interval.
import { errMsg } from '../util/misc.js';

interface Task { name: string; timer: NodeJS.Timeout | null; stopped: boolean; failures: number }
const tasks: Task[] = [];

export function every(name: string, intervalMs: () => number, fn: () => Promise<void> | void, opts: { immediate?: boolean } = {}) {
  const t: Task = { name, timer: null, stopped: false, failures: 0 };
  tasks.push(t);
  const run = async () => {
    if (t.stopped) return;
    const start = Date.now();
    try {
      await fn();
      t.failures = 0;
    } catch (e) {
      t.failures++;
      if (t.failures <= 3 || t.failures % 50 === 0) console.error(`[task ${name}] ${errMsg(e)}`);
    }
    if (t.stopped) return;
    const base = intervalMs();
    const backoff = t.failures > 0 ? Math.min(base * 2 ** Math.min(t.failures, 5), 5 * 60000) : base;
    const elapsed = Date.now() - start;
    t.timer = setTimeout(run, Math.max(50, backoff - (t.failures ? 0 : elapsed)));
  };
  t.timer = setTimeout(run, opts.immediate === false ? intervalMs() : 10);
  return () => {
    t.stopped = true;
    if (t.timer) clearTimeout(t.timer);
  };
}

export function stopAll() {
  for (const t of tasks) {
    t.stopped = true;
    if (t.timer) clearTimeout(t.timer);
  }
}
