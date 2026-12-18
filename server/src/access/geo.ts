// Geo-IP: DB-IP "IP to City Lite" (CC BY 4.0), local lookups. Private IPs are never resolved.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { config } from '../config.js';
import { isPrivateIp } from '../util/ip.js';
import { errMsg } from '../util/misc.js';
import { getMeta, setMeta } from '../db/db.js';
import { sources } from '../core/source.js';
import { settings } from '../core/settings.js';
import { MmdbReader } from './mmdb.js';
import { L, lang, onLanguageChange } from '../i18n.js';

export interface GeoResult { country: string | null; cc: string | null; city: string | null; region: string | null; lat: number | null; lon: number | null; acc: 'city' | 'country' | null }

const dir = () => path.join(config.dataDir, 'geo');
const dbFile = () => path.join(dir(), 'dbip-city-lite.mmdb');
let reader: MmdbReader | null = null;
let downloading = false;
let lastError: string | null = null;

export function geoInfo() {
  return {
    loaded: !!reader,
    version: getMeta('geo.version'),
    buildEpoch: reader?.meta?.build_epoch ? reader.meta.build_epoch * 1000 : null,
    type: reader?.meta?.database_type ?? null,
    downloading,
    error: lastError,
    attribution: { text: 'IP-Geolocation by DB-IP', url: 'https://db-ip.com', license: 'CC BY 4.0' },
    autoUpdate: settings().geo.autoUpdate && config.geoAutoDownload,
  };
}

const noDbReason = () =>
  L('Without a database, addresses cannot be mapped to a location. Counters and the table keep working.', 'Ohne Datenbank lassen sich Adressen keinem Ort zuordnen. Zähler und Tabelle funktionieren weiter.');

function open() {
  try {
    if (!fs.existsSync(dbFile())) {
      sources.unavailable('geo', noDbReason(), 'geo.nodb');
      return;
    }
    reader?.close();
    reader = new MmdbReader(dbFile());
    sources.ok('geo');
  } catch (e) {
    reader = null;
    sources.error('geo', L('Geo database corrupted', 'Geo-Datenbank beschädigt'), errMsg(e));
  }
}

export async function downloadGeo(): Promise<{ ok: boolean; version?: string; error?: string }> {
  if (downloading) return { ok: false, error: L('Download already in progress', 'Download läuft bereits') };
  downloading = true;
  lastError = null;
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const now = new Date();
    for (const back of [0, 1]) {
      const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
      const ver = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const url = config.geoDbUrl.replace('{YYYY}', String(d.getFullYear())).replace('{MM}', String(d.getMonth() + 1).padStart(2, '0'));
      const r = await fetch(url, { signal: AbortSignal.timeout(600000) });
      if (r.status === 404) continue;
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const tmp = dbFile() + '.tmp';
      await pipeline(Readable.fromWeb(r.body as any), zlib.createGunzip(), fs.createWriteStream(tmp));
      // Sanity check: must be a valid MMDB file
      const test = new MmdbReader(tmp);
      test.close();
      fs.renameSync(tmp, dbFile());
      setMeta('geo.version', ver);
      open();
      return { ok: true, version: ver };
    }
    throw new Error(L('No database found for this or the previous month', 'Keine Datenbank für diesen oder den Vormonat gefunden'));
  } catch (e) {
    lastError = errMsg(e);
    if (!reader) sources.error('geo', L('Geo database could not be loaded', 'Geo-Datenbank konnte nicht geladen werden'), lastError);
    return { ok: false, error: lastError };
  } finally {
    downloading = false;
  }
}

export function lookup(ip: string): GeoResult | null {
  if (!reader || isPrivateIp(ip)) return null;
  try {
    const r = reader.lookup(ip);
    if (!r) return null;
    const name = (o: any) => (lang() === 'de' ? o?.names?.de ?? o?.names?.en : o?.names?.en ?? o?.names?.de) ?? null;
    const city = name(r.city);
    const lat = r.location?.latitude ?? null;
    const lon = r.location?.longitude ?? null;
    return {
      country: name(r.country), cc: r.country?.iso_code ?? null, city,
      region: r.subdivisions?.[0] ? name(r.subdivisions[0]) : null,
      lat, lon, acc: city && lat !== null ? 'city' : lat !== null ? 'country' : null,
    };
  } catch {
    return null;
  }
}

export async function startGeo() {
  sources.define('geo', () => L('Geo-IP database (DB-IP City Lite)', 'Geo-IP-Datenbank (DB-IP City Lite)'), 'Geo');
  open();
  onLanguageChange(() => {
    if (!reader && sources.get('geo')?.reasonKey === 'geo.nodb') sources.unavailable('geo', noDbReason(), 'geo.nodb');
  });
  const check = async () => {
    if (!(settings().geo.autoUpdate && config.geoAutoDownload)) return;
    const cur = getMeta('geo.version');
    const now = new Date();
    const want = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    if (!reader || (cur && cur < want && now.getDate() >= 3)) await downloadGeo();
  };
  void check();
  setInterval(() => void check(), 12 * 3600e3);
}
