// Client for cc-agent (internal network, shared key in /data/agent.key).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

let key: string | null = null;

export function ensureAgentKey(): string {
  if (key) return key;
  const dir = path.join(config.dataDir, 'agent');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'agent.key');
  try {
    key = fs.readFileSync(f, 'utf8').trim();
  } catch {
    key = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(f, key, { mode: 0o640 });
  }
  return key;
}

export async function agentGet<T>(p: string, timeoutMs = 4000): Promise<T> {
  const r = await fetch(config.agentUrl + p, { headers: { 'x-cc-agent-key': ensureAgentKey() }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`agent ${p}: HTTP ${r.status}`);
  return (await r.json()) as T;
}

export async function agentPost<T>(p: string, body: unknown, timeoutMs = 15000): Promise<{ status: number; body: T }> {
  const r = await fetch(config.agentUrl + p, {
    method: 'POST',
    headers: { 'x-cc-agent-key': ensureAgentKey(), 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as T };
}
