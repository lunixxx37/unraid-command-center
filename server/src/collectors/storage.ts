// Storage: disks/pools/array from Unraid's emhttp state, SMART from emhttp/smart, I/O from /proc/diskstats.
import path from 'node:path';
import { config } from '../config.js';
import { readText, parseIni, listDir } from '../util/fsx.js';
import { round } from '../util/misc.js';
import { sources } from '../core/source.js';
import { hub } from '../core/hub.js';
import { record } from '../core/history.js';
import { every } from '../core/scheduler.js';
import { settings } from '../core/settings.js';
import { getSensors } from './system.js';
import { L, onLanguageChange } from '../i18n.js';

export interface SmartInfo {
  kind: 'ata' | 'nvme' | 'none';
  health: 'ok' | 'warn' | 'crit' | 'unknown';
  issues: string[];
  attrs: { id?: number; name: string; value?: number; worst?: number; thresh?: number; raw: string; failed?: string; flag?: 'warn' | 'crit' }[];
  powerOnHours: number | null;
  wear: number | null; // % used up (NVMe Percentage Used)
}

const WATCH_ATA: Record<number, 'warn' | 'crit'> = { 5: 'crit', 187: 'warn', 188: 'warn', 197: 'crit', 198: 'crit', 199: 'warn' };

export function parseSmart(text: string): SmartInfo {
  const info: SmartInfo = { kind: 'none', health: 'unknown', issues: [], attrs: [], powerOnHours: null, wear: null };
  if (/SMART Attributes Data Structure/.test(text)) {
    info.kind = 'ata';
    for (const line of text.split('\n')) {
      const m = /^\s*(\d+)\s+(\S+)\s+0x[0-9a-f]+\s+(\d+)\s+(\d+)\s+(\d+)\s+\S+\s+\S+\s+(\S+)\s+(.*)$/.exec(line);
      if (!m) continue;
      const id = Number(m[1]);
      const raw = m[7].trim();
      const rawNum = Number(raw.split(/[\s/(]/)[0]);
      const a: SmartInfo['attrs'][0] = { id, name: m[2], value: Number(m[3]), worst: Number(m[4]), thresh: Number(m[5]), failed: m[6] === '-' ? undefined : m[6], raw };
      if (a.failed) {
        a.flag = 'crit';
        info.issues.push(`${a.name}: ${a.failed}`);
      } else if (WATCH_ATA[id] && rawNum > 0) {
        a.flag = WATCH_ATA[id];
        info.issues.push(`${a.name} = ${rawNum}`);
      }
      if (id === 9) info.powerOnHours = rawNum;
      info.attrs.push(a);
    }
  } else if (/SMART\/Health Information \(NVMe/.test(text) || /Percentage Used/.test(text)) {
    info.kind = 'nvme';
    for (const line of text.split('\n')) {
      const m = /^([A-Za-z][^:]+):\s+(.*)$/.exec(line);
      if (!m || /^(smartctl|Copyright)/.test(m[1])) continue;
      const name = m[1].trim();
      const raw = m[2].trim();
      const a: SmartInfo['attrs'][0] = { name, raw };
      const num = Number(raw.replace(/[,%].*$/, '').replace(/,/g, '').split(' ')[0]);
      if (name === 'Critical Warning' && raw !== '0x00') { a.flag = 'crit'; info.issues.push(`Critical Warning ${raw}`); }
      if (name === 'Media and Data Integrity Errors' && num > 0) { a.flag = 'crit'; info.issues.push(L('Media errors {n}', 'Medienfehler {n}', { n: num })); }
      if (name === 'Percentage Used') {
        info.wear = num;
        if (num >= 90) { a.flag = 'crit'; info.issues.push(L('Wear {n} %', 'Verschleiß {n} %', { n: num })); }
        else if (num >= 70) { a.flag = 'warn'; info.issues.push(L('Wear {n} %', 'Verschleiß {n} %', { n: num })); }
      }
      if (name === 'Available Spare') {
        const thr = /Available Spare Threshold:\s+(\d+)/.exec(text);
        if (thr && num <= Number(thr[1])) { a.flag = 'crit'; info.issues.push(L('Spare below threshold', 'Reserve unter Schwelle')); }
      }
      if (name === 'Power On Hours') info.powerOnHours = Number(raw.replace(/,/g, ''));
      info.attrs.push(a);
    }
  }
  if (info.kind !== 'none') {
    info.health = info.attrs.some((a) => a.flag === 'crit') ? 'crit' : info.attrs.some((a) => a.flag === 'warn') ? 'warn' : 'ok';
  }
  return info;
}

/** Repair double-encoded UTF-8 (e.g. "FÃ¼r"). */
function fixMojibake(t: string): string {
  if (!/[ÃÂ][\u0080-\u00bf]/.test(t)) return t;
  try {
    const r = Buffer.from(t, 'latin1').toString('utf8');
    return r.includes('\ufffd') ? t : r;
  } catch {
    return t;
  }
}

// diskstats → bytes/s
let prevIo: Map<string, { t: number; r: number; w: number; busy: number }> = new Map();
async function readDiskIo(): Promise<Map<string, { read: number; write: number; util: number }>> {
  const out = new Map<string, { read: number; write: number; util: number }>();
  const text = await readText(`${config.procSelf}/diskstats`);
  if (!text) return out;
  const t = Date.now();
  const next = new Map<string, { t: number; r: number; w: number; busy: number }>();
  for (const line of text.split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p.length < 14) continue;
    const dev = p[2];
    if (!/^(sd[a-z]+|nvme\d+n\d+|md\d+p\d+)$/.test(dev)) continue;
    const cur = { t, r: Number(p[5]) * 512, w: Number(p[9]) * 512, busy: Number(p[12]) };
    next.set(dev, cur);
    const pr = prevIo.get(dev);
    if (pr && t > pr.t) {
      const dt = (t - pr.t) / 1000;
      out.set(dev, { read: Math.max(0, (cur.r - pr.r) / dt), write: Math.max(0, (cur.w - pr.w) / dt), util: Math.min(100, ((cur.busy - pr.busy) / (t - pr.t)) * 100) });
    }
  }
  prevIo = next;
  return out;
}

const poolName = (disk: string) => disk.replace(/\d+$/, '') || disk;
const FS_KEYS = ['fsType', 'fsStatus', 'fsProfile', 'fsSize', 'fsFree', 'fsUsed'];

/**
 * One entry per physical disk. With internal boot, disks.ini lists a boot device twice: as a member of its pool
 * (type "Cache") and as the boot device (type "Boot"). The Boot section is folded into the pool section, matched by
 * device as on Unraid's own Main page. A pool used only for booting has no usage of its own and shows that of the boot
 * partition; a pool that also holds data (bootPool "yes") never does. `boot` is the name of the Boot section, or null.
 */
export function mergeBootSections(ini: Record<string, Record<string, string>>): { name: string; d: Record<string, string>; boot: string | null }[] {
  const present = Object.entries(ini).filter(([name, d]) => name && d.device && !(d.status ?? '').startsWith('DISK_NP'));
  const members = present.filter(([, d]) => d.type === 'Cache');
  const pooled = new Set(members.map(([, d]) => d.device));
  const holdsData = new Set(members.filter(([, d]) => d.bootPool === 'yes').map(([name]) => poolName(name)));
  const isTwin = (d: Record<string, string>) => d.type === 'Boot' && pooled.has(d.device);
  const twins = new Map(present.filter(([, d]) => isTwin(d)).map(([name, d]) => [d.device, { name, d }]));
  return present
    .filter(([, d]) => !isTwin(d))
    .map(([name, d]) => {
      const twin = d.type === 'Cache' ? twins.get(d.device) : undefined;
      if (!twin) return { name, d, boot: d.type === 'Boot' ? name : null };
      const m = { ...d };
      if (!(Number(d.fsSize) > 0) && !holdsData.has(poolName(name))) for (const k of FS_KEYS) m[k] = twin.d[k] || d[k] || '';
      if (d.status === 'DISK_OK' && twin.d.status && twin.d.status !== 'DISK_OK') Object.assign(m, { status: twin.d.status, color: twin.d.color ?? d.color });
      return { name, d: m, boot: twin.name };
    });
}

const SAFE_VAR_KEYS = ['NAME', 'version', 'mdState', 'mdResync', 'mdResyncPos', 'mdResyncSize', 'mdResyncDb', 'mdResyncDt', 'mdResyncAction', 'mdResyncCorr', 'sbSynced', 'sbSynced2', 'sbSyncErrs', 'sbSyncExit', 'fsState', 'shareMoverActive', 'mdNumDisabled', 'mdNumInvalid', 'mdNumMissing', 'COMMENT', 'timeZone', 'PORT', 'PORTSSL', 'USE_SSL'];
export let varIni: Record<string, string> = {};
let smartCache = new Map<string, { text: string; parsed: SmartInfo }>();
let lastStorage: any = null;
let lastIo: Map<string, { read: number; write: number; util: number }> = new Map();

async function readEmhttp() {
  const disksText = await readText(path.join(config.emhttp, 'disks.ini'));
  if (!disksText) {
    sources.unavailable('storage.emhttp', L('Unraid\'s state files (/var/local/emhttp) are not mounted.', 'Unraids Statusdateien (/var/local/emhttp) sind nicht eingebunden.'), undefined, `${config.emhttp}/disks.ini`);
    return;
  }
  const varText = await readText(path.join(config.emhttp, 'var.ini'));
  if (varText) {
    const all = parseIni(varText)[''] ?? {};
    varIni = Object.fromEntries(SAFE_VAR_KEYS.filter((k) => k in all).map((k) => [k, all[k]])); // csrf_token and similar keys are never copied
  }
  const ini = parseIni(disksText);
  const smartDir = path.join(config.emhttp, 'smart');
  const sensors = getSensors();
  const disks: any[] = [];
  for (const { name, d, boot } of mergeBootSections(ini)) {
    const smartText = (await readText(path.join(smartDir, name))) || (boot && boot !== name ? await readText(path.join(smartDir, boot)) : null);
    let smart: SmartInfo | null = null;
    if (smartText) {
      const c = smartCache.get(name);
      smart = c && c.text === smartText ? c.parsed : parseSmart(smartText);
      smartCache.set(name, { text: smartText, parsed: smart });
    }
    const serial = (d.id ?? '').split('_').pop() ?? '';
    const transport = d.transport ?? '';
    const kind = d.type === 'Flash' || (name === 'flash' && d.type !== 'Boot') ? 'flash' : transport === 'nvme' ? 'nvme' : d.rotational === '1' ? 'hdd' : 'ssd';
    const tempNum = Number(d.temp);
    let temp: number | null = Number.isFinite(tempNum) ? tempNum : null;
    if (temp === null && kind === 'nvme') temp = sensors.find((s) => s.kind === 'nvme' && s.device && serial.includes(s.device) && /Composite/.test(s.label))?.value ?? null;
    const kb = (v?: string) => (v && v !== '' && !Number.isNaN(Number(v)) ? Number(v) * 1024 : null);
    const io = lastIo.get(d.device);
    disks.push({
      name, device: d.device, kind, role: d.type, model: (d.id ?? '').replace(/_[^_]+$/, '').replace(/_/g, ' '), serial,
      size: kb(d.size), status: d.status, color: d.color, spundown: d.spundown === '1',
      temp: d.temp === '*' ? null : temp, tempState: d.temp === '*' ? 'spundown' : temp === null ? 'none' : 'ok',
      reads: Number(d.numReads) || 0, writes: Number(d.numWrites) || 0, errors: Number(d.numErrors) || 0,
      fs: d.fsType || null, fsStatus: d.fsStatus || null, fsSize: kb(d.fsSize), fsFree: kb(d.fsFree), fsUsed: kb(d.fsUsed), fsProfile: d.fsProfile || null,
      warnPct: d.warning ? Number(d.warning) : null, critPct: d.critical ? Number(d.critical) : null,
      pool: d.type === 'Cache' ? poolName(name) : null, boot: boot !== null,
      io: io ? { read: round(io.read, 0), write: round(io.write, 0), util: round(io.util, 1) } : null,
      smart: smart ? { kind: smart.kind, health: smart.health, issues: smart.issues, powerOnHours: smart.powerOnHours, wear: smart.wear } : null,
    });
  }
  // ZFS pool state
  const pools: Record<string, string | null> = {};
  for (const p of await listDir(`${config.procSelf}/spl/kstat/zfs`)) {
    const st = await readText(`${config.procSelf}/spl/kstat/zfs/${p}/state`);
    if (st) pools[p] = st.trim();
  }
  // Shares
  const sharesText = await readText(path.join(config.emhttp, 'shares.ini'));
  const shares = sharesText
    ? Object.entries(parseIni(sharesText))
        .filter(([n]) => n)
        .map(([n, s]) => ({ name: n, comment: fixMojibake(s.comment ?? ''), useCache: s.useCache ?? '', pool: s.cachePool || null, free: Number(s.free) * 1024 || null, used: Number(s.used) * 1024 || null, color: s.color ?? '' }))
    : [];
  const v = varIni;
  const resyncSize = Number(v.mdResyncSize) || 0;
  const resyncPos = Number(v.mdResyncPos) || 0;
  const running = Number(v.mdResync) > 0;
  const rateKBs = Number(v.mdResyncDt) > 0 ? Number(v.mdResyncDb) / Number(v.mdResyncDt) : null;
  const parity = {
    running,
    action: v.mdResyncAction ?? null,
    progressPct: running && resyncSize ? round((resyncPos / resyncSize) * 100, 2) : null,
    rate: rateKBs !== null ? rateKBs * 1024 : null,
    etaSec: running && rateKBs ? Math.round((resyncSize - resyncPos) / rateKBs) : null,
    errors: Number(v.sbSyncErrs) || 0,
    lastStart: v.sbSynced ? Number(v.sbSynced) * 1000 : null,
    lastEnd: v.sbSynced2 ? Number(v.sbSynced2) * 1000 : null,
    lastExit: v.sbSyncExit !== undefined ? Number(v.sbSyncExit) : null,
    correcting: v.mdResyncCorr === '1',
    pausedOrStopped: !running && resyncPos > 0 && resyncPos < resyncSize,
  };
  lastStorage = {
    array: { state: v.mdState ?? null, fsState: v.fsState ?? null, disabled: Number(v.mdNumDisabled) || 0, invalid: Number(v.mdNumInvalid) || 0, missing: Number(v.mdNumMissing) || 0, moverActive: v.shareMoverActive === 'yes' },
    parity,
    disks,
    pools,
    shares,
  };
  for (const d of disks) {
    record(`disk.${d.name}.temp`, d.temp);
    if (d.fsSize && d.fsUsed !== null) record(`disk.${d.name}.usedPct`, (d.fsUsed / d.fsSize) * 100);
  }
  sources.ok('storage.emhttp');
  sources.ok('storage.smart');
}

export async function startStorage() {
  sources.define('storage.emhttp', () => L('Unraid disk state (emhttp)', 'Unraid-Plattenstatus (emhttp)'), 'Storage', settings().intervals.storage);
  sources.define('storage.smart', 'SMART (emhttp/smart)', 'Storage', settings().intervals.storage);
  sources.define('storage.io', () => L('Disk I/O (/proc/diskstats)', 'Platten-I/O (/proc/diskstats)'), 'Storage', 3000);
  sources.define('backup.target', () => L('Backup target', 'Backup-Ziel'), 'Services');
  const backupTarget = () =>
    sources.unavailable('backup.target', L('The backup target cannot be checked from the server.', 'Das Backup-Ziel lässt sich vom Server aus nicht prüfen.'), 'backup.target');
  backupTarget();
  onLanguageChange(backupTarget);
  every('storage', () => settings().intervals.storage, readEmhttp);
  every('diskio', () => 3000, async () => {
    lastIo = await readDiskIo();
    if (!lastIo.size && !prevIo.size) {
      sources.error('storage.io', L('/proc/diskstats not readable', '/proc/diskstats nicht lesbar'));
      return;
    }
    sources.ok('storage.io');
    const devs: Record<string, any> = {};
    for (const [dev, io] of lastIo) {
      devs[dev] = { read: round(io.read, 0), write: round(io.write, 0), util: round(io.util, 1) };
      record(`io.${dev}.read`, io.read);
      record(`io.${dev}.write`, io.write);
    }
    // Map to disk names (copy live rates into the disk list)
    if (lastStorage) for (const d of lastStorage.disks) d.io = devs[d.device] ?? d.io;
    hub.publish('diskio', devs);
    if (lastStorage) hub.publish('storage', lastStorage);
  });
}

export function getStorage() {
  return lastStorage;
}
export function getSmartDetail(name: string): SmartInfo | null {
  return smartCache.get(name)?.parsed ?? null;
}
