// Offline world map (DESIGN §7.6): world-atlas (TopoJSON) → GeoJSON → echarts.registerMap.
// The land dot grid and the graticule are computed once and cached.
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import topology from 'world-atlas/countries-110m.json';
import { echarts } from '@/components/ui';

export const MAP_NAME = 'cc-world';
/** Map extent: 84° N to 58° S, Antarctica hidden. */
export const BOUNDS: [[number, number], [number, number]] = [[-180, 84], [180, -58]];
const DOT_STEP = 1.9;

type Ring = [number, number][];
interface Poly { rings: Ring[]; bbox: [number, number, number, number] }

let registered = false;
let polys: Poly[] = [];
let dots: [number, number][] | null = null;
let grat: { coords: [number, number][] }[] | null = null;

/** Register the map once (idempotent). */
export function ensureWorld() {
  if (registered) return;
  const topo = topology as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  const fc = feature(topo, topo.objects.countries) as unknown as GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { name: string }>;
  fc.features = fc.features.filter((f) => f.id !== '010' && f.properties?.name !== 'Antarctica');
  echarts.registerMap(MAP_NAME, fc as any);
  polys = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    const list = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const p of list) {
      const rings = p as Ring[];
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      for (const [x, y] of rings[0]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      polys.push({ rings, bbox: [x0, y0, x1, y1] });
    }
  }
  registered = true;
}

function inRing(x: number, y: number, r: Ring): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** Dot grid of land areas (1.9° spacing), computed once. */
export function landDots(): [number, number][] {
  if (dots) return dots;
  ensureWorld();
  const out: [number, number][] = [];
  for (let lat = 82.5; lat >= -57; lat -= DOT_STEP) {
    for (let lon = -179; lon <= 180; lon += DOT_STEP) {
      for (const p of polys) {
        const b = p.bbox;
        if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
        if (inRing(lon, lat, p.rings[0]) && !p.rings.slice(1).some((h) => inRing(lon, lat, h))) {
          out.push([Math.round(lon * 100) / 100, Math.round(lat * 100) / 100]);
          break;
        }
      }
    }
  }
  dots = out;
  return out;
}

/** Graticule: meridians every 30°, parallels every 20°. */
export function graticule() {
  if (grat) return grat;
  const g: { coords: [number, number][] }[] = [];
  for (let lon = -150; lon <= 180; lon += 30) {
    const c: [number, number][] = [];
    for (let lat = -58; lat <= 84; lat += 2) c.push([lon, lat]);
    g.push({ coords: c });
  }
  for (let lat = -40; lat <= 80; lat += 20) {
    const c: [number, number][] = [];
    for (let lon = -180; lon <= 180; lon += 4) c.push([lon, lat]);
    g.push({ coords: c });
  }
  grat = g;
  return g;
}

/** Great-circle distance in km (for the duration of the light dots). */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Duration of a light dot: 2.2–5 s depending on distance. */
export function flowSeconds(a: [number, number], b: [number, number]): number {
  return Math.round((2.2 + Math.min(1, distanceKm(a, b) / 16000) * 2.8) * 10) / 10;
}
