// Data source registry: every source reports ok | degraded | unavailable | error | stale with a reason.
import { EventEmitter } from 'node:events';

export type SourceState = 'ok' | 'degraded' | 'unavailable' | 'error' | 'stale' | 'pending';

export interface SourceInfo {
  id: string;
  label: string;
  group: string;
  state: SourceState;
  /** Key for a predefined UI text (DESIGN §12.2), e.g. "gpu.passthrough" */
  reasonKey?: string;
  /** Sentence explaining why (in the configured language) */
  reason?: string;
  /** Technical line (code, path, since when) */
  detail?: string;
  since: number;
  lastOk?: number;
  intervalMs?: number;
}

/** A label is either fixed text or a function, so it follows the current language setting. */
export type SourceLabel = string | (() => string);

class SourceRegistry extends EventEmitter {
  private m = new Map<string, SourceInfo>();
  private labels = new Map<string, SourceLabel>();

  /** Registers a source. Calling it again for the same id replaces the label (state is kept). */
  define(id: string, label: SourceLabel, group: string, intervalMs?: number) {
    this.labels.set(id, label);
    if (!this.m.has(id)) this.m.set(id, { id, label: this.label(id), group, state: 'pending', since: Date.now(), intervalMs });
    return id;
  }

  private label(id: string): string {
    const l = this.labels.get(id);
    if (l === undefined) return this.m.get(id)?.label ?? id;
    return typeof l === 'function' ? l() : l;
  }

  private set(id: string, patch: Partial<SourceInfo>) {
    const cur = this.m.get(id) ?? { id, label: id, group: 'other', state: 'pending' as SourceState, since: Date.now() };
    const changed = patch.state !== undefined && patch.state !== cur.state;
    const next = { ...cur, ...patch, since: changed ? Date.now() : cur.since };
    if (patch.state === 'ok') {
      next.lastOk = Date.now();
      if (changed) { delete next.reason; delete next.detail; delete next.reasonKey; }
    }
    this.m.set(id, next);
    if (changed || patch.reason !== cur.reason) this.emit('change', { ...next, label: this.label(id) });
  }

  ok(id: string) {
    this.set(id, { state: 'ok' });
  }
  degraded(id: string, reason: string, reasonKey?: string) {
    this.set(id, { state: 'degraded', reason, reasonKey, lastOk: Date.now() });
  }
  unavailable(id: string, reason: string, reasonKey?: string, detail?: string) {
    this.set(id, { state: 'unavailable', reason, reasonKey, detail });
  }
  error(id: string, reason: string, detail?: string) {
    this.set(id, { state: 'error', reason, detail });
  }
  get(id: string) {
    const s = this.m.get(id);
    return s ? { ...s, label: this.label(id) } : s;
  }
  isOk(id: string) {
    const s = this.m.get(id)?.state;
    return s === 'ok' || s === 'degraded';
  }
  list(): SourceInfo[] {
    const nowTs = Date.now();
    return [...this.m.values()].map((s) => {
      const withLabel = { ...s, label: this.label(s.id) };
      // Stale: ok, but the last success is older than 3 intervals
      if ((s.state === 'ok' || s.state === 'degraded') && s.intervalMs && s.lastOk && nowTs - s.lastOk > s.intervalMs * 3 + 2000) {
        return { ...withLabel, state: 'stale' as SourceState };
      }
      return withLabel;
    });
  }
  /** Short form for payloads: {state, reason, reasonKey, ts} */
  q(id: string) {
    const s = this.list().find((x) => x.id === id);
    if (!s) return { state: 'pending' as SourceState };
    return { state: s.state, reason: s.reason, reasonKey: s.reasonKey, detail: s.detail, ts: s.lastOk ?? null };
  }
}

export const sources = new SourceRegistry();
