// Pub/sub between collectors and WebSocket clients. Batches updates into one frame per flush.
export interface Client {
  id: number;
  topics: Set<string>;
  send: (data: string) => void;
  queue: Map<string, { ts: number; d: unknown }>;
  appendQueue: { t: string; ts: number; d: unknown }[];
  isOpen: () => boolean;
  logFilter?: (row: any) => boolean;
}

/** Topics with append semantics (every element counts, not just the latest state). */
const APPEND_TOPICS = new Set(['logs', 'events', 'geo.live', 'alerts.new', 'conns.new']);

class Hub {
  private clients = new Map<number, Client>();
  private latest = new Map<string, { ts: number; d: unknown }>();
  private seq = 0;
  private flushTimer: NodeJS.Timeout | null = null;
  private demandListeners: ((topic: string, active: boolean) => void)[] = [];

  add(send: (s: string) => void, isOpen: () => boolean): Client {
    const c: Client = { id: ++this.seq, topics: new Set(), send, queue: new Map(), appendQueue: [], isOpen };
    this.clients.set(c.id, c);
    return c;
  }

  remove(c: Client) {
    const before = new Set(c.topics);
    this.clients.delete(c.id);
    for (const t of before) if (!this.hasSubscribers(t)) this.demandListeners.forEach((l) => l(t, false));
  }

  subscribe(c: Client, topics: string[]) {
    const snap: { t: string; ts: number; d: unknown }[] = [];
    for (const t of topics.slice(0, 64)) {
      if (typeof t !== 'string' || t.length > 64) continue;
      const wasActive = this.hasSubscribers(t);
      c.topics.add(t);
      if (!wasActive) this.demandListeners.forEach((l) => l(t, true));
      const l = this.latest.get(t);
      if (l && !APPEND_TOPICS.has(t)) snap.push({ t, ts: l.ts, d: l.d });
    }
    if (snap.length) c.send(JSON.stringify({ t: 'batch', items: snap }));
  }

  unsubscribe(c: Client, topics: string[]) {
    for (const t of topics) {
      c.topics.delete(t);
      if (!this.hasSubscribers(t)) this.demandListeners.forEach((l) => l(t, false));
    }
  }

  hasSubscribers(topic: string): boolean {
    for (const c of this.clients.values()) if (c.topics.has(topic)) return true;
    return false;
  }

  clientCount() {
    return this.clients.size;
  }

  onDemand(fn: (topic: string, active: boolean) => void) {
    this.demandListeners.push(fn);
  }

  getLatest<T = unknown>(topic: string): T | undefined {
    return this.latest.get(topic)?.d as T | undefined;
  }

  publish(topic: string, d: unknown) {
    const ts = Date.now();
    if (!APPEND_TOPICS.has(topic)) this.latest.set(topic, { ts, d });
    for (const c of this.clients.values()) {
      if (!c.topics.has(topic)) continue;
      if (APPEND_TOPICS.has(topic)) {
        if (topic === 'logs' && c.logFilter && !c.logFilter(d)) continue;
        if (c.appendQueue.length < 2000) c.appendQueue.push({ t: topic, ts, d });
      } else c.queue.set(topic, { ts, d });
    }
    this.scheduleFlush();
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 120);
  }

  private flush() {
    for (const c of this.clients.values()) {
      if (!c.isOpen()) continue;
      if (!c.queue.size && !c.appendQueue.length) continue;
      const items: { t: string; ts: number; d: unknown }[] = [];
      for (const [t, v] of c.queue) items.push({ t, ts: v.ts, d: v.d });
      items.push(...c.appendQueue);
      c.queue.clear();
      c.appendQueue = [];
      try {
        c.send(JSON.stringify({ t: 'batch', items }));
      } catch {
        /* client gone */
      }
    }
  }
}

export const hub = new Hub();
