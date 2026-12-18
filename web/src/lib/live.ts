// WebSocket live data: one socket, reference-counted topic subscriptions, reconnect with backoff.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { useAuth } from './api';

export type ConnState = 'connecting' | 'open' | 'closed' | 'paused';

interface LiveMeta {
  state: ConnState;
  lastMessage: number | null;
  disconnectedSince: number | null;
  retryAt: number | null;
  reconnectedAt: number | null;
  set: (p: Partial<LiveMeta>) => void;
}
export const useLiveMeta = create<LiveMeta>((set) => ({ state: 'connecting', lastMessage: null, disconnectedSince: null, retryAt: null, reconnectedAt: null, set: (p) => set(p) }));

type Listener = () => void;
const latest = new Map<string, { ts: number; d: unknown }>();
const topicListeners = new Map<string, Set<Listener>>();
const streamHandlers = new Map<string, Set<(d: any, ts: number) => void>>();
const refs = new Map<string, number>();
let ws: WebSocket | null = null;
let backoff = 1000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let paused = false;
let logFilter: unknown = null;

function send(m: unknown) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function handle(items: { t: string; ts: number; d: unknown }[]) {
  useLiveMeta.getState().set({ lastMessage: Date.now() });
  for (const it of items) {
    const hs = streamHandlers.get(it.t);
    if (hs) for (const h of hs) h(it.d, it.ts);
    if (paused) continue;
    latest.set(it.t, { ts: it.ts, d: it.d });
    const ls = topicListeners.get(it.t);
    if (ls) for (const l of ls) l();
  }
}

export function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  if (!useAuth.getState().user) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/api/ws`);
  ws = sock;
  useLiveMeta.getState().set({ state: 'connecting' });
  sock.onopen = () => {
    const wasDown = useLiveMeta.getState().disconnectedSince !== null;
    backoff = 1000;
    useLiveMeta.getState().set({ state: paused ? 'paused' : 'open', disconnectedSince: null, retryAt: null, reconnectedAt: wasDown ? Date.now() : null });
    const topics = [...refs.entries()].filter(([, n]) => n > 0).map(([t]) => t);
    if (topics.length) send({ sub: topics });
    if (logFilter !== null) send({ logFilter });
  };
  sock.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data);
      if (m.t === 'batch') handle(m.items);
    } catch { /* ignorieren */ }
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    ws = null;
    if (ev.code === 4401) {
      useAuth.getState().set({ user: null, csrf: null });
      return;
    }
    const meta = useLiveMeta.getState();
    meta.set({ state: 'closed', disconnectedSince: meta.disconnectedSince ?? Date.now(), retryAt: Date.now() + backoff });
    retryTimer = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 15000);
  };
}

export function reconnectNow() {
  if (retryTimer) clearTimeout(retryTimer);
  backoff = 1000;
  connect();
}

export function disconnect() {
  if (retryTimer) clearTimeout(retryTimer);
  ws?.close();
  ws = null;
}

export function setPaused(p: boolean) {
  paused = p;
  useLiveMeta.getState().set({ state: p ? 'paused' : ws?.readyState === WebSocket.OPEN ? 'open' : 'connecting' });
}

export function setLogFilter(f: unknown) {
  logFilter = f;
  send({ logFilter: f });
}

function addRef(topic: string) {
  const n = (refs.get(topic) ?? 0) + 1;
  refs.set(topic, n);
  if (n === 1) send({ sub: [topic] });
}
function release(topic: string) {
  const n = (refs.get(topic) ?? 1) - 1;
  refs.set(topic, n);
  if (n <= 0) {
    refs.delete(topic);
    setTimeout(() => {
      if (!refs.get(topic)) send({ unsub: [topic] });
    }, 3000);
  }
}

/** Latest value of a topic (re-renders on every update). */
export function useTopic<T>(topic: string): { data: T | undefined; ts: number | null } {
  useEffect(() => {
    addRef(topic);
    return () => release(topic);
  }, [topic]);
  const subscribe = (l: Listener) => {
    let s = topicListeners.get(topic);
    if (!s) topicListeners.set(topic, (s = new Set()));
    s.add(l);
    return () => s!.delete(l);
  };
  const snap = useSyncExternalStore(subscribe, () => latest.get(topic));
  return { data: snap?.d as T | undefined, ts: snap?.ts ?? null };
}

/** Append topics (logs, events, geo.live): handler for every element. */
export function useStream<T>(topic: string, handler: (d: T, ts: number) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const h = (d: T, ts: number) => ref.current(d, ts);
    let s = streamHandlers.get(topic);
    if (!s) streamHandlers.set(topic, (s = new Set()));
    s.add(h);
    addRef(topic);
    return () => {
      s!.delete(h);
      release(topic);
    };
  }, [topic]);
}

export function getLatest<T>(topic: string): T | undefined {
  return latest.get(topic)?.d as T | undefined;
}

/** Stale detection: last value older than 3 intervals, or disconnected. */
export function useIsStale(ts: number | null, intervalMs = 2000): boolean {
  const conn = useLiveMeta((s) => s.state);
  const now = useNowCoarse();
  if (conn === 'closed') return ts !== null;
  if (ts === null) return false;
  return now - ts > intervalMs * 3 + 2500;
}

// coarse shared clock (1 s) for staleness and relative times
let nowVal = Date.now();
const nowListeners = new Set<Listener>();
setInterval(() => {
  nowVal = Date.now();
  for (const l of nowListeners) l();
}, 1000);
export function useNowCoarse(): number {
  return useSyncExternalStore(
    (l) => {
      nowListeners.add(l);
      return () => nowListeners.delete(l);
    },
    () => nowVal,
  );
}
