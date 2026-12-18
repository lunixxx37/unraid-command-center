// Robust polling file tail (works on FUSE/SMB): detects rotation and truncation.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import zlib from 'node:zlib';
import readline from 'node:readline';

export interface TailOptions {
  /** Bytes from the end of the file read at start (backfill). 0 = new lines only. */
  backfillBytes?: number;
  pollMs?: number;
  /** Maximum bytes read per poll (protection against huge jumps). */
  maxChunk?: number;
  onLine: (line: string, pos: number) => void;
  onError?: (code: string, msg: string) => void;
  onOk?: () => void;
}

export class Tail {
  private fd: fsp.FileHandle | null = null;
  private ino = -1;
  private pos = 0;
  private partial = '';
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private busy = false;

  constructor(public file: string, private opts: TailOptions) {}

  async start() {
    await this.open(true);
    this.timer = setInterval(() => void this.poll(), this.opts.pollMs ?? 1000);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    void this.fd?.close().catch(() => {});
  }

  private async open(initial: boolean) {
    try {
      const st = await fsp.stat(this.file);
      await this.fd?.close().catch(() => {});
      this.fd = await fsp.open(this.file, 'r');
      this.ino = st.ino;
      const back = initial ? this.opts.backfillBytes ?? 0 : Number.MAX_SAFE_INTEGER;
      this.pos = initial ? Math.max(0, st.size - back) : 0;
      this.partial = '';
      if (initial && this.pos > 0) this.partial = '\u0000skip'; // discard the first (partial) line
      this.opts.onOk?.();
    } catch (e: any) {
      this.fd = null;
      this.opts.onError?.(e?.code ?? 'ERR', e?.message ?? String(e));
    }
  }

  private async poll() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      let st: fs.Stats;
      try {
        st = await fsp.stat(this.file);
      } catch (e: any) {
        this.opts.onError?.(e?.code ?? 'ERR', e?.message ?? String(e));
        await this.fd?.close().catch(() => {});
        this.fd = null;
        return;
      }
      if (!this.fd || st.ino !== this.ino || st.size < this.pos) {
        // Rotation: the rest of the old file is lost or already read; read the new file from the start
        await this.open(false);
        if (!this.fd) return;
      }
      const max = this.opts.maxChunk ?? 4 * 1024 * 1024;
      let remaining = st.size - this.pos;
      if (remaining > max) {
        // jump too large: skip to the last max bytes
        this.pos = st.size - max;
        this.partial = '\u0000skip';
        remaining = max;
      }
      while (remaining > 0 && !this.stopped) {
        const n = Math.min(remaining, 256 * 1024);
        const buf = Buffer.allocUnsafe(n);
        const { bytesRead } = await this.fd!.read(buf, 0, n, this.pos);
        if (bytesRead <= 0) break;
        this.pos += bytesRead;
        remaining -= bytesRead;
        this.consume(buf.subarray(0, bytesRead).toString('utf8'));
      }
    } finally {
      this.busy = false;
    }
  }

  private consume(chunk: string) {
    let data = this.partial + chunk;
    let skipFirst = false;
    if (data.startsWith('\u0000skip')) {
      data = data.slice(5);
      skipFirst = true;
    }
    const lines = data.split('\n');
    this.partial = lines.pop() ?? '';
    if (skipFirst) {
      if (lines.length) lines.shift();
      else this.partial = '\u0000skip' + this.partial;
    }
    for (const l of lines) {
      const line = l.endsWith('\r') ? l.slice(0, -1) : l;
      if (line) this.opts.onLine(line, this.pos);
    }
  }
}

/** Reads a whole (optionally gzipped) file line by line – for backfill from rotated logs. */
export async function readLines(file: string, onLine: (l: string, idx: number) => void): Promise<void> {
  const stream = fs.createReadStream(file);
  const input = file.endsWith('.gz') ? stream.pipe(zlib.createGunzip()) : stream;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  let i = 0;
  for await (const line of rl) onLine(line, i++);
}
