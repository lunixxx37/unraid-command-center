// World map (DESIGN §7.6, §7.6.1, §9.2): offline ECharts geo, dot grid, server marker, five access types,
// each with its own shape, line style and colour, light dots (looping or one-shot), clustering < 14 px, tunnel tile.
// Reusable (e.g. as an Overview widget): knows no API, only normalised points.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleSlash, Crosshair, Minus, Plus } from 'lucide-react';
import { chartResizer, echarts, hexA } from '@/components/ui';
import { useChartTheme, type ChartTheme } from '@/lib/chartTheme';
import { reducedMotion } from '@/lib/prefs';
import * as f from '@/lib/format';
import { BOUNDS, MAP_NAME, ensureWorld, flowSeconds, graticule, landDots } from './worldData';
import { bottomLabelBox, pickLabels, rightLabelBox, type Box } from './labels';
import { t, useLocale } from '@/i18n';

export type PointKind = 'http' | 'direct' | 'outbound';
export interface MapPoint {
  id: string;
  kind: PointKind;
  /** country only (marker at the country centroid) */
  approx: boolean;
  lat: number;
  lon: number;
  n: number;
  city: string | null;
  country: string | null;
  cc: string | null;
  last: number | null;
  first?: number | null;
  ips?: number;
  sightings?: number;
  owners?: string[];
  vpn?: boolean;
}
export interface MapFlight { id: string; kind: PointKind; lat: number; lon: number }

export interface WorldMapProps {
  points: MapPoint[];
  server: { lat: number; lon: number; label: string } | null;
  /** Counter for the "Origin hidden" tile; null = no tile */
  tunnel?: { count: number; ip: string | null; unit?: string } | null;
  /** Show the tile on the map (otherwise the page shows the counter as a row) */
  tunnelTile?: boolean;
  /** Looping light dots for the 12 most frequent inbound sources */
  loops?: boolean;
  /** One-shot light dots (live); new IDs run exactly once */
  flights?: MapFlight[];
  highlightOwner?: string | null;
  hostNet?: string[];
  maxLinesIn?: number;
  maxLinesOut?: number;
  maxMarkersOut?: number;
  onPointClick?: (p: MapPoint) => void;
  children?: ReactNode;
  className?: string;
  ariaLabel?: string;
  /** Text labels next to the largest clusters (default true); false hides them at every zoom level */
  labels?: boolean;
}

interface Cluster { key: string; kind: PointKind; approx: boolean; lat: number; lon: number; n: number; members: MapPoint[]; px: [number, number]; offset?: boolean }

const MAX_FLIGHTS = 12;
const TOTAL_MARKERS = 300;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
function remScale() {
  return (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
}
/** English source labels; translate with t() at render time. */
export const KIND_WORD: Record<PointKind, string> = { http: 'HTTP via reverse proxy', direct: 'Direct network connection', outbound: 'Outbound connection' };

function colorOf(th: ChartTheme, k: PointKind, approx: boolean) {
  if (approx) return k === 'outbound' ? th.mapOutbound : th.mapApprox;
  return k === 'http' ? th.mapHttp : k === 'direct' ? th.mapDirect : th.mapOutbound;
}
function placeName(p: { city: string | null; country: string | null; approx?: boolean }) {
  if (p.approx || !p.city) return p.country ?? t('Unknown');
  return `${p.city}${p.country ? `, ${p.country}` : ''}`;
}

/** Clustering in screen space: same type, distance < minPx. */
function clusterPoints(points: MapPoint[], toPx: (lon: number, lat: number) => [number, number] | null, minPx: number): Cluster[] {
  const out: Cluster[] = [];
  const sorted = [...points].sort((a, b) => b.n - a.n);
  for (const p of sorted) {
    const px = toPx(p.lon, p.lat);
    if (!px) continue;
    const hit = out.find((c) => c.kind === p.kind && c.approx === p.approx && Math.hypot(c.px[0] - px[0], c.px[1] - px[1]) < minPx);
    if (hit) {
      hit.n += p.n;
      hit.members.push(p);
    } else out.push({ key: `${p.kind}${p.approx ? '~' : ''}|${p.id}`, kind: p.kind, approx: p.approx, lat: p.lat, lon: p.lon, n: p.n, members: [p], px });
  }
  return out;
}

function tooltipHtml(c: Cluster, hostNet: string[]): string {
  const m = c.members;
  const head = c.kind === 'outbound' ? `<span style="color:var(--cc-map-outbound)">▲</span> ${t(KIND_WORD.outbound)}` : c.kind === 'http' ? `<span style="color:var(--cc-map-http)">●</span> ${t(KIND_WORD.http)}` : `<span style="color:var(--cc-map-direct)">◆</span> ${t(KIND_WORD.direct)}`;
  const approxWord = c.approx ? t('Country only · centroid') : t('City (approximate)');
  const rows: [string, string][] = [];
  const last = Math.max(...m.map((x) => x.last ?? 0)) || null;
  if (c.kind === 'outbound') {
    const ips = m.reduce((a, x) => a + (x.ips ?? 0), 0);
    const sight = m.reduce((a, x) => a + (x.sightings ?? 0), 0);
    const owners = [...new Set(m.flatMap((x) => x.owners ?? []))];
    const from = owners.slice(0, 3).map((o) => (hostNet.includes(o) ? esc(t('Host ({name}, host network, container cannot be separated)', { name: o })) : esc(o))).join(', ') + (owners.length > 3 ? ` ${esc(t('+ {n} more', { n: owners.length - 3 }))}` : '');
    const first = Math.min(...m.map((x) => x.first ?? Infinity));
    rows.push([t('Targets'), f.count(ips)], [t('Sightings'), f.count(sight)], [t('From'), from || '–'], [t('First seen'), Number.isFinite(first) ? f.time(first) : '–'], [t('Last seen'), last && Date.now() - last < 15000 ? t('{time} (active)', { time: f.time(last) }) : f.time(last)]);
  } else {
    rows.push([c.kind === 'http' ? t('Requests') : t('Connections'), f.count(c.n)]);
    const ips = m.reduce((a, x) => a + (x.ips ?? 0), 0);
    if (ips) rows.push([t('Addresses'), f.count(ips)]);
    rows.push([t('Last seen'), last ? (Date.now() - last < 86400e3 ? f.time(last) : f.dateTime(last)) : '–']);
  }
  const placeLines = m.length > 1 ? esc(t('{n} locations clustered · click to zoom in', { n: m.length })) : `${esc(placeName(m[0]))} · ${esc(approxWord)}`;
  const vpn = m.some((x) => x.vpn) ? `<div style="margin-top:0.25rem;color:var(--cc-text-2)">${esc(t('The target is the VPN endpoint. Where the traffic goes after that is not visible.'))}</div>` : '';
  const oper = c.kind === 'outbound' ? `<div class="cc-ctip-r"><span>${esc(t('Operator'))}</span><b class="hatch" style="padding:0 0.375rem;border-radius:999px;color:var(--cc-text-3);font-weight:400">${esc(t('unknown'))}</b></div>` : '';
  const foot = c.kind === 'outbound' ? `<div style="margin-top:0.375rem;padding-top:0.375rem;border-top:1px solid var(--cc-line-1);color:var(--cc-text-3);font-size:0.6875rem">${esc(t('Sampled every 5 s. Shorter connections may be missed. Volume cannot be measured.'))}</div>` : '';
  return `<div class="cc-ctip" style="max-width:18.75rem;white-space:normal"><div class="cc-ctip-h" style="font-family:var(--cc-font-sans);color:var(--cc-text-2)">${head}</div><div style="color:var(--cc-text-1);margin-bottom:0.25rem">${placeLines}</div>${rows.map(([k, v]) => `<div class="cc-ctip-r"><span>${k}</span><b>${v}</b></div>`).join('')}${oper}${vpn}${foot}</div>`;
}

export function WorldMap({ points, server, tunnel, tunnelTile = true, loops, flights, highlightOwner, hostNet = [], maxLinesIn = 40, maxLinesOut = 25, maxMarkersOut = 150, onPointClick, children, className = '', ariaLabel, labels = true }: WorldMapProps) {
  const theme = useChartTheme();
  const locale = useLocale();
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const view = useRef<{ zoom: number; center: [number, number] | undefined }>({ zoom: 1, center: undefined });
  const props = useRef({ points, server, loops, highlightOwner, hostNet, maxLinesIn, maxLinesOut, maxMarkersOut, onPointClick, theme, labels });
  props.current = { points, server, loops, highlightOwner, hostNet, maxLinesIn, maxLinesOut, maxMarkersOut, onPointClick, theme, labels };
  const clusters = useRef<Cluster[]>([]);
  const active = useRef(new Map<string, { f: MapFlight; period: number; until: number }>());
  const seen = useRef(new Set<string>());
  const [tile, setTile] = useState<{ sx: number; sy: number; w: number; h: number } | null>(null);
  const renderRef = useRef<() => void>(() => {});

  // ---------- Build the option ----------
  renderRef.current = () => {
    const c = chart.current;
    if (!c || document.hidden) return;
    const p = props.current;
    const th = p.theme;
    const s = remScale();
    const w = c.getWidth();
    const zoom = view.current.zoom;
    const reduced = reducedMotion();
    const geo = {
      map: MAP_NAME,
      roam: true,
      aspectScale: 0.75,
      boundingCoords: BOUNDS,
      zoom,
      center: view.current.center,
      scaleLimit: { min: 1, max: 12 },
      itemStyle: { areaColor: zoom >= 2.5 ? th.mapLandHover : th.mapLand, borderColor: th.mapBorder, borderWidth: 0.5 },
      emphasis: { disabled: true },
      select: { disabled: true },
      tooltip: { show: false },
      label: { show: false },
    };
    if (!(c.getOption() as any)?.geo) c.setOption({ geo });
    const toPx = (lon: number, lat: number) => {
      const r = c.convertToPixel({ geoIndex: 0 }, [lon, lat]) as number[] | undefined;
      return r && Number.isFinite(r[0]) ? ([r[0], r[1]] as [number, number]) : null;
    };
    const srv = p.server ? ([p.server.lon, p.server.lat] as [number, number]) : null;
    const srvPx = srv ? toPx(srv[0], srv[1]) : null;

    // Clustering (only within the same direction and type)
    let cl = clusterPoints(p.points, toPx, 14 * s);
    const inC = cl.filter((x) => x.kind !== 'outbound');
    const outC = cl.filter((x) => x.kind === 'outbound').slice(0, p.maxMarkersOut);
    cl = [...inC.slice(0, TOTAL_MARKERS - outC.length), ...outC];
    for (const o of outC) o.offset = inC.some((i) => Math.hypot(i.px[0] - o.px[0], i.px[1] - o.px[1]) < 14 * s);
    clusters.current = cl;
    const showAllLabels = zoom >= 3;

    const dimmed = (x: Cluster) => !!p.highlightOwner && !x.members.some((m) => m.owners?.includes(p.highlightOwner!));
    const inSize = (n: number) => Math.min(28, 2 * (2.2 + 0.75 * Math.sqrt(n))) * s;
    const outSize = (n: number) => Math.min(30, 5 + 1.5 * Math.sqrt(n)) * s * 1.15;
    // symbol size of a cluster in its marker series (m-http, m-direct, m-approx, m-out, m-outapprox below)
    const markSize = (x: Cluster) => (x.kind === 'outbound' ? outSize(x.n) * (x.approx ? 1.7 : 1) : x.approx ? inSize(x.n) + 2 * s : inSize(x.n) * (x.kind === 'direct' ? 1.25 : 1));
    const labelRich = { a: { color: th.text2, fontFamily: th.fontMono, fontSize: 10 * s, fontWeight: 500 }, b: { color: th.text3, fontFamily: th.fontMono, fontSize: 10 * s } };
    const labelText = (x: Cluster) => `{a|${(x.members.length > 1 ? t('{n} locations', { n: x.members.length }) : x.approx ? x.members[0].country ?? '' : x.members[0].city ?? x.members[0].country ?? '').replace(/[{}|]/g, '')}} {b|${f.count(x.n)}}`;
    const srvRich = { a: { color: th.text1, fontFamily: th.fontMono, fontSize: 10 * s, fontWeight: 500 }, b: { color: th.text3, fontFamily: th.fontMono, fontSize: 10 * s } };
    const srvText = p.server ? `{a|${p.server.label.split(' · ')[0].replace(/[{}|]/g, '')}} {b|${(p.server.label.split(' · ')[1] ?? '').replace(/[{}|]/g, '')}}` : '';
    const textSize = (text: string, rich: typeof labelRich) => echarts.format.getTextRect(text, undefined, undefined, undefined, undefined, rich);
    // Labels: the 8 largest clusters (from zoom 3 all), largest first; one that would overlap the server marker, the
    // server label or a larger cluster's label stays hidden (the tooltip still names it)
    const reserved: Box[] = [];
    if (srvPx) {
      const r = textSize(srvText, srvRich);
      reserved.push({ x: srvPx[0] - 6 * s, y: srvPx[1] - 6 * s, w: 12 * s, h: 12 * s }, bottomLabelBox(srvPx, 12 * s, 10, r.width, r.height));
    }
    const labelled =
      p.labels === false
        ? new Set<string>()
        : pickLabels(
            [...cl]
              .sort((a, b) => b.n - a.n)
              .slice(0, showAllLabels ? cl.length : 8)
              .map((x) => {
                const r = textSize(labelText(x), labelRich);
                return { key: x.key, box: rightLabelBox(x.px, markSize(x), 6, r.width, r.height, x.offset ? 8 * s : 0) };
              }),
            reserved,
          );
    const labelOf = (x: Cluster) => ({
      show: labelled.has(x.key),
      formatter: labelText(x),
      position: 'right',
      distance: 6,
      rich: labelRich,
    });
    const item = (x: Cluster, size: number, extra: any = {}) => ({ value: [x.lon, x.lat], symbolSize: size, key: x.key, label: labelOf(x), itemStyle: { opacity: dimmed(x) ? 0.2 : 1 }, ...extra });

    const series: any[] = [];
    series.push({ id: 'grat', type: 'lines', coordinateSystem: 'geo', polyline: true, silent: true, z: 1, lineStyle: { color: th.line1, width: 1, opacity: 1 }, data: graticule() });
    const dotOpacity = zoom <= 2 ? 1 : zoom >= 3 ? 0 : 3 - zoom;
    series.push({ id: 'dots', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 2, symbol: 'circle', symbolSize: Math.max(1.4, (3.2 * w) / 1400), large: true, itemStyle: { color: th.mapDot, opacity: dotOpacity }, data: dotOpacity > 0 ? landDots() : [] });

    // Uncertainty rings (c) – radius at least 46 px in world view
    const approxIn = cl.filter((x) => x.approx && x.kind !== 'outbound');
    const approxOut = cl.filter((x) => x.approx && x.kind === 'outbound');
    series.push({
      id: 'u-ring', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 3,
      data: [...approxIn, ...approxOut].map((x) => ({ value: [x.lon, x.lat], symbolSize: 92 * s * Math.sqrt(zoom), itemStyle: { color: hexA(colorOf(th, x.kind, true), 0.05), borderColor: colorOf(th, x.kind, true), borderWidth: 1, borderType: [2, 4], opacity: (dimmed(x) ? 0.2 : 1) * (x.kind === 'outbound' ? 0.4 : 0.7) } })),
    });

    // Lines
    const far = (x: Cluster) => !srvPx || Math.hypot(x.px[0] - srvPx[0], x.px[1] - srvPx[1]) > 26 * s;
    const lineIn = srv ? inC.filter(far).slice(0, p.maxLinesIn) : [];
    const lineOut = srv ? outC.filter(far).slice(0, p.maxLinesOut) : [];
    const lineSeries = (id: string, list: Cluster[], style: any, out = false) => ({
      id, type: 'lines', coordinateSystem: 'geo', silent: true, z: 4,
      symbol: out ? ['none', 'arrow'] : 'none', symbolSize: out ? 5 * s : 0,
      lineStyle: { width: 1.2, curveness: out ? -0.24 : 0.24, cap: 'round', ...style },
      data: list.map((x) => ({ coords: out ? [srv!, [x.lon, x.lat]] : [[x.lon, x.lat], srv!], lineStyle: dimmed(x) ? { opacity: 0.12 } : undefined })),
    });
    series.push(lineSeries('l-http', lineIn.filter((x) => x.kind === 'http' && !x.approx), { color: th.mapHttp, opacity: 0.6, type: 'solid' }));
    series.push(lineSeries('l-direct', lineIn.filter((x) => x.kind === 'direct' && !x.approx), { color: th.mapDirect, opacity: 0.7, type: [5, 4] }));
    series.push(lineSeries('l-approx', lineIn.filter((x) => x.approx), { color: th.mapApprox, opacity: 0.55, type: [1, 5] }));
    series.push(lineSeries('l-out', lineOut.filter((x) => !x.approx), { color: th.mapOutbound, opacity: 0.55, type: [8, 3, 1, 3] }, true));
    series.push(lineSeries('l-outapprox', lineOut.filter((x) => x.approx), { color: th.mapOutbound, opacity: 0.22, type: [8, 3, 1, 3] }, true));

    // Looping light dots: the 12 most frequent inbound sources (not approximate)
    if (p.loops && !reduced && srv) {
      lineIn
        .filter((x) => !x.approx)
        .slice(0, 12)
        .forEach((x, i) => {
          series.push({
            id: `loop-${x.key}`, type: 'lines', coordinateSystem: 'geo', silent: true, z: 5,
            effect: { show: true, period: flowSeconds([x.lon, x.lat], srv), delay: i * 370, trailLength: 0.25, symbol: 'circle', symbolSize: 4 * s, color: colorOf(th, x.kind, false), loop: true },
            lineStyle: { opacity: 0, width: 0, curveness: 0.24 },
            data: [{ coords: [[x.lon, x.lat], srv] }],
          });
        });
    }
    // One-shot light dots (live)
    if (!reduced && srv) {
      for (const [id, a] of active.current) {
        const out = a.f.kind === 'outbound';
        series.push({
          id: `fl-${id}`, type: 'lines', coordinateSystem: 'geo', silent: true, z: 6,
          effect: { show: true, period: a.period, trailLength: 0.25, symbol: 'circle', symbolSize: 4 * s, color: colorOf(th, a.f.kind, false), loop: false },
          lineStyle: { opacity: 0, width: 0, curveness: out ? -0.24 : 0.24 },
          data: [{ coords: out ? [srv, [a.f.lon, a.f.lat]] : [[a.f.lon, a.f.lat], srv] }],
        });
      }
    }

    // Halos (16 %) and markers
    const http = cl.filter((x) => x.kind === 'http' && !x.approx);
    const direct = cl.filter((x) => x.kind === 'direct' && !x.approx);
    const outb = outC.filter((x) => !x.approx);
    const offs = (x: Cluster) => (x.offset ? [8 * s, 0] : [0, 0]);
    series.push({ id: 'h-in', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 7, data: [...http.map((x) => ({ value: [x.lon, x.lat], symbol: 'circle', symbolSize: inSize(x.n) * 2.4, itemStyle: { color: hexA(th.mapHttp, 0.16), opacity: dimmed(x) ? 0.2 : 1 } })), ...direct.map((x) => ({ value: [x.lon, x.lat], symbol: 'circle', symbolSize: inSize(x.n) * 2.4, itemStyle: { color: hexA(th.mapDirect, 0.16), opacity: dimmed(x) ? 0.2 : 1 } }))] });
    series.push({ id: 'h-out', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 7, data: outb.map((x) => ({ value: [x.lon, x.lat], symbol: 'triangle', symbolOffset: offs(x), symbolSize: outSize(x.n) * 2.1, itemStyle: { color: hexA(th.mapOutbound, 0.16), opacity: dimmed(x) ? 0.2 : 1 } })) });
    const tip = { formatter: (pr: any) => (pr.data?.key ? tooltipHtml(clusters.current.find((x) => x.key === pr.data.key)!, props.current.hostNet) : '') };
    series.push({ id: 'm-http', type: 'scatter', coordinateSystem: 'geo', z: 8, symbol: 'circle', cursor: 'pointer', tooltip: tip, itemStyle: { color: th.mapHttp }, emphasis: { scale: 1.3 }, data: http.map((x) => item(x, inSize(x.n))) });
    series.push({ id: 'm-direct', type: 'scatter', coordinateSystem: 'geo', z: 8, symbol: 'diamond', cursor: 'pointer', tooltip: tip, itemStyle: { color: th.mapDirect }, emphasis: { scale: 1.3 }, data: direct.map((x) => item(x, inSize(x.n) * 1.25)) });
    series.push({ id: 'm-approx', type: 'scatter', coordinateSystem: 'geo', z: 8, symbol: 'circle', cursor: 'pointer', tooltip: tip, itemStyle: { color: 'transparent', borderColor: th.mapApprox, borderWidth: 1.4 }, data: approxIn.map((x) => item(x, inSize(x.n) + 2 * s)) });
    series.push({ id: 'm-out', type: 'scatter', coordinateSystem: 'geo', z: 8, symbol: 'triangle', cursor: 'pointer', tooltip: tip, itemStyle: { color: th.mapOutbound }, emphasis: { scale: 1.3 }, data: outb.map((x) => item(x, outSize(x.n), { symbolOffset: offs(x) })) });
    series.push({ id: 'm-outapprox', type: 'scatter', coordinateSystem: 'geo', z: 8, symbol: 'circle', cursor: 'pointer', tooltip: tip, itemStyle: { color: 'transparent', borderColor: th.mapOutbound, borderWidth: 1.2, opacity: 0.6 }, data: approxOut.map((x) => item(x, outSize(x.n) * 1.7, { symbolOffset: offs(x) })) });
    series.push({ id: 'm-outapprox-t', type: 'scatter', coordinateSystem: 'geo', z: 9, silent: true, symbol: 'triangle', itemStyle: { color: 'transparent', borderColor: th.mapOutbound, borderWidth: 1.2, opacity: 0.6 }, data: approxOut.map((x) => ({ value: [x.lon, x.lat], symbolSize: outSize(x.n) * 0.8, symbolOffset: offs(x) })) });
    // VPN endpoint: small lock on the triangle
    series.push({
      id: 'm-vpn', type: 'scatter', coordinateSystem: 'geo', z: 10, silent: true,
      symbol: 'path://M3,8V5.5a3,3 0 0 1 6,0V8M1.5,8h9v6.5h-9z', symbolKeepAspect: true,
      itemStyle: { color: th.surface1, borderColor: th.text1, borderWidth: 1 },
      data: outC.filter((x) => x.members.some((m) => m.vpn)).map((x) => ({ value: [x.lon, x.lat], symbolSize: 9 * s, symbolOffset: [(x.offset ? 8 : 0) * s + 7 * s, -7 * s] })),
    });

    // Server: ring with crosshair, pulsing halo, label
    if (srv) {
      if (!reduced) series.push({ id: 'srv-pulse', type: 'effectScatter', coordinateSystem: 'geo', silent: true, z: 11, symbolSize: 12 * s, rippleEffect: { period: 2.4, scale: 2.6, brushType: 'fill', number: 1 }, itemStyle: { color: hexA(th.mapServer, 0.14) }, data: [srv] });
      series.push({ id: 'srv-x', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 12, symbol: 'path://M0,18H7M29,18H36M18,0V7M18,29V36', symbolSize: 36 * s, itemStyle: { color: 'transparent', borderColor: hexA(th.mapServer, 0.55), borderWidth: 1 }, data: [srv] });
      series.push({
        id: 'srv', type: 'scatter', coordinateSystem: 'geo', z: 13, symbol: 'circle', symbolSize: 12 * s,
        itemStyle: { color: 'transparent', borderColor: th.mapServer, borderWidth: 1.5 },
        tooltip: { formatter: () => `<div class="cc-ctip"><div style="color:var(--cc-text-1)">${esc(p.server!.label)}</div><div style="color:var(--cc-text-3)">${esc(t('Location from settings'))}</div></div>` },
        label: { show: true, position: 'bottom', distance: 10, formatter: srvText, rich: srvRich },
        data: [srv],
      });
      series.push({ id: 'srv-c', type: 'scatter', coordinateSystem: 'geo', silent: true, z: 14, symbol: 'circle', symbolSize: 4 * s, itemStyle: { color: th.mapServer }, data: [srv] });
    }

    c.setOption(
      {
        animation: !reduced,
        animationDurationUpdate: 0,
        tooltip: { trigger: 'item', confine: true, transitionDuration: 0, backgroundColor: th.surface3, borderWidth: 0, padding: [8, 10], extraCssText: `border-radius:7px;box-shadow:0 12px 32px -8px rgb(0 0 0 / .7), 0 0 0 1px ${th.line2};` },
        geo,
        series,
      },
      { replaceMerge: ['series'] },
    );
    const h = c.getHeight();
    if (srvPx) setTile((old) => (old && Math.abs(old.sx - srvPx[0]) < 0.5 && Math.abs(old.sy - srvPx[1]) < 0.5 && old.w === w && old.h === h ? old : { sx: srvPx[0], sy: srvPx[1], w, h }));
    else setTile(null);
  };

  // ---------- Instance ----------
  useEffect(() => {
    ensureWorld();
    const c = echarts.init(el.current!, undefined, { renderer: 'canvas' });
    chart.current = c;
    let roamT: ReturnType<typeof setTimeout> | null = null;
    c.on('georoam', () => {
      const g = (c.getOption() as any).geo?.[0];
      if (g) view.current = { zoom: g.zoom ?? 1, center: g.center };
      if (roamT) clearTimeout(roamT);
      roamT = setTimeout(() => renderRef.current(), 140);
    });
    c.on('click', (pr: any) => {
      const key = pr.data?.key;
      if (!key) return;
      const cl = clusters.current.find((x) => x.key === key);
      if (!cl) return;
      if (cl.members.length > 1) {
        view.current = { zoom: Math.min(12, view.current.zoom * 2.5), center: [cl.lon, cl.lat] };
        renderRef.current();
      } else props.current.onPointClick?.(cl.members[0]);
    });
    // follows the container's size, also right after a size transition (shared scheduling with useEChart)
    const resizer = chartResizer(
      () => {
        c.resize({ animation: { duration: 0 } });
        renderRef.current();
      },
      { width: c.getWidth(), height: c.getHeight() },
    );
    const ro = new ResizeObserver(([e]) => {
      if (e) resizer.observe(e.contentRect.width, e.contentRect.height);
    });
    ro.observe(el.current!);
    const vis = () => !document.hidden && renderRef.current();
    document.addEventListener('visibilitychange', vis);
    renderRef.current();
    return () => {
      ro.disconnect();
      resizer.dispose();
      document.removeEventListener('visibilitychange', vis);
      if (roamT) clearTimeout(roamT);
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    renderRef.current();
  }, [points, server, loops, highlightOwner, maxLinesIn, maxLinesOut, maxMarkersOut, theme, locale, labels]);

  // One-shot light dots: start new IDs, remove them when finished
  useEffect(() => {
    if (!flights?.length || !server) return;
    let added = false;
    for (const fl of flights) {
      if (seen.current.has(fl.id)) continue;
      seen.current.add(fl.id);
      if (reducedMotion()) continue;
      const period = flowSeconds([fl.lon, fl.lat], [server.lon, server.lat]);
      active.current.set(fl.id, { f: fl, period, until: Date.now() + period * 1000 + 300 });
      added = true;
      setTimeout(() => {
        active.current.delete(fl.id);
        renderRef.current();
      }, period * 1000 + 400);
    }
    if (seen.current.size > 2000) seen.current = new Set([...seen.current].slice(-1000));
    while (active.current.size > MAX_FLIGHTS) active.current.delete(active.current.keys().next().value!);
    if (added) renderRef.current();
  }, [flights, server]);

  const zoomBy = (k: number) => {
    view.current = { ...view.current, zoom: Math.max(1, Math.min(12, view.current.zoom * k)) };
    if (view.current.zoom === 1) view.current.center = undefined;
    renderRef.current();
  };
  const centerServer = () => {
    if (!server) return;
    view.current = { zoom: Math.max(view.current.zoom, 2), center: [server.lon, server.lat] };
    renderRef.current();
  };

  // Tunnel tile north-west of the server (moves with it, stays visible)
  const showTile = tunnelTile && tunnel && tile && tile.w >= 560;
  let tilePos: { left: number; top: number } | null = null;
  if (showTile && tile) {
    const s = remScale();
    const tw = 15.5 * 16 * s, th = 7.25 * 16 * s;
    tilePos = { left: Math.max(8 * s, Math.min(tile.w - tw - 8 * s, tile.sx - tw - 4.5 * 16 * s)), top: Math.max(8 * s, Math.min(tile.h - th - 8 * s, tile.sy - th - 3 * 16 * s)) };
  }

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`} style={{ background: 'radial-gradient(70% 90% at 52% 38%, var(--cc-surface-2), var(--cc-surface-1) 70%)' }}>
      <div ref={el} className="absolute inset-0" role="img" aria-label={ariaLabel ?? t('World map of access')} />
      {showTile && tile && tilePos && (
        <>
          <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden>
            <path
              d={`M${tile.sx},${tile.sy} C${tile.sx - 40},${tile.sy - 50} ${tilePos.left + 15.5 * 16 * remScale() + 30},${tilePos.top + 60} ${tilePos.left + 15.5 * 16 * remScale()},${tilePos.top + 7.25 * 8 * remScale()}`}
              fill="none"
              stroke="var(--cc-text-3)"
              strokeWidth={7}
              strokeDasharray="1.5 4"
              opacity={0.55}
            />
          </svg>
          <div className="hatch pointer-events-auto absolute rounded-[var(--cc-radius-md)] bg-surface-2 px-3 py-2.5" style={{ left: tilePos.left, top: tilePos.top, width: '15.5rem', boxShadow: 'inset 0 0 0 1px var(--cc-line-3), 0 8px 24px -8px rgb(0 0 0 / .5)' }} role="note">
            <span className="label-micro flex items-center gap-1.5 text-fg-2">
              <CircleSlash className="size-3.5" />
              {t('Origin hidden · tunnel')}
            </span>
            <div className="val mt-0.5 text-2xl leading-7 tracking-tight text-fg-1">
              {f.count(tunnel!.count)}
              <span className="cc-unit">{tunnel!.unit ?? t('requests')}</span>
            </div>
            <p className="text-2xs leading-4 text-fg-3">
              {(() => {
                const [pre, post] = t('arrive via {ip}. The real source is not in the proxy logs and is not estimated.').split('{ip}');
                return (
                  <>
                    {pre}
                    <span className="num">{tunnel!.ip ?? t('the tunnel')}</span>
                    {post}
                  </>
                );
              })()}
            </p>
          </div>
        </>
      )}
      <div className="cc-float absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-[var(--cc-radius-md)]" style={{ boxShadow: '0 0 0 1px var(--cc-line-2)' }}>
        <button className="cc-iconbtn" aria-label={t('Zoom in')} title={t('Zoom in')} onClick={() => zoomBy(1.6)}>
          <Plus />
        </button>
        <button className="cc-iconbtn border-t border-line-1" aria-label={t('Zoom out')} title={t('Zoom out')} onClick={() => zoomBy(1 / 1.6)}>
          <Minus />
        </button>
        <button className="cc-iconbtn border-t border-line-1" aria-label={t('Center on server')} title={t('Center on server')} onClick={centerServer} disabled={!server}>
          <Crosshair />
        </button>
      </div>
      {children}
    </div>
  );
}
