// Response of GET /api/geo?range=&dir= (server: access.ts › geoQuery). acc: 1 = city, 2 = country only.
export type GeoRange = 'live' | '1h' | '24h' | '7d' | '30d';
export type GeoDir = 'in' | 'out' | 'both';

export interface GeoInfo { loaded: boolean; version: string | null; buildEpoch: number | null; type: string | null; downloading: boolean; error: string | null; attribution: { text: string; url: string; license: string } }
export interface GeoPlace { lat: number | null; lon: number | null; city: string | null; country: string | null; cc: string | null; acc: number | null; n: number; last: number | null; ips: number }
export interface GeoDirect extends GeoPlace { sightings: number; owners: string | null }
export interface GeoOutbound extends GeoPlace { sightings: number; first: number | null; owners: string | null; vpn: number }
export interface GeoTopIp { ip: string; kind: 'http' | 'tunnel'; n: number; last: number; city: string | null; country: string | null; cc: string | null; acc: number | null; top_host: string | null }
export interface GeoRecent { ts: number; ip: string; kind: 'http' | 'tunnel'; host: string | null; method: string | null; path: string | null; status: number | null; city: string | null; country: string | null; cc: string | null; acc: number | null }
export interface GeoOutTarget { owner: string; ip: string; port: number; city: string | null; country: string | null; cc: string | null; acc: number | null; first: number; last: number; sightings: number; vpn: number }
export interface GeoByContainer { owner: string; targets: number; countries: number; last: number; vpn: number }

export interface GeoResp {
  range: GeoRange; dir: GeoDir; from: number; geo: GeoInfo; server: { lat: number | null; lon: number | null; label: string };
  http?: GeoPlace[]; direct?: GeoDirect[]; tunnel?: number; httpTotal?: number; unlocated?: number; lan?: number;
  topCountries?: { cc: string; country: string; http: number; direct: number }[];
  topIps?: GeoTopIp[]; recent?: GeoRecent[];
  timeline?: { bucket: number; rows: { b: number; kind: 'http' | 'tunnel'; n: number }[] };
  outbound?: GeoOutbound[]; byContainer?: GeoByContainer[]; outTargets?: GeoOutTarget[];
  outTopCountries?: { cc: string; country: string; n: number }[];
}

export interface IpAccess { ts: number; kind: string; host: string | null; method: string | null; path: string | null; status: number | null; bytes: number | null; ua: string | null; city: string | null; country: string | null; cc: string | null }
