import fs from 'node:fs';
import fsp from 'node:fs/promises';

/** Reads a file; null if missing/unreadable. The error code is kept in lastError. */
export async function readText(p: string): Promise<string | null> {
  try {
    return await fsp.readFile(p, 'utf8');
  } catch {
    return null;
  }
}

export function readTextSync(p: string): string | null {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

export async function readNum(p: string): Promise<number | null> {
  const t = await readText(p);
  if (t === null) return null;
  const n = Number(t.trim());
  return Number.isFinite(n) ? n : null;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

export async function listDir(p: string): Promise<string[]> {
  try {
    return await fsp.readdir(p);
  } catch {
    return [];
  }
}

/** Returns the error code (EACCES, ENOENT …) or null if readable. */
export async function accessError(p: string): Promise<string | null> {
  try {
    await fsp.access(p, fs.constants.R_OK);
    return null;
  } catch (e: any) {
    return e?.code ?? 'ERR';
  }
}

/** Parses Unraid INI files (emhttp): [section] / ["section"] and key="value". */
export function parseIni(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  let cur = '';
  out[cur] = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const sec = /^\[\s*"?([^"\]]*)"?\s*\]$/.exec(line);
    if (sec) {
      cur = sec[1];
      out[cur] ??= {};
      continue;
    }
    const kv = /^([^=]+?)=(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    out[cur][kv[1].trim()] = v;
  }
  return out;
}
