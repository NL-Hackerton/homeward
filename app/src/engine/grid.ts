/** Terrain grid around a planning point: 256 x 256 cells of 100 m. Mirrors research_model/fetch_incidents.py. */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

export const N = 256;
export const CELL = 100;
export const HALF = (N * CELL) / 2;
const SS = 4;
const SIZE = N * SS;
const Z_VECTOR = 14;
const Z_DEM = 12;

export const LINES = ["road", "trail", "stream", "rail"] as const;
export const AREAS = ["water", "wood", "rock", "wet", "built"] as const;
export type Layer = (typeof LINES)[number] | (typeof AREAS)[number];
export type LngLat = { lng: number; lat: number };

/** A named feature near the search, used to resolve place names in messages without a network lookup. */
export type Place = { name: string; kind: string; cells: number[] };

export type Grid = {
  origin: LngLat;
  dem: Float32Array;
  layers: Record<Layer, Float32Array>;
  places: Place[];
  missingTiles: number;
};

/** Map class to grid layer, per source layer of the OpenMapTiles schema. */
const TRANSPORT: Record<string, Layer> = {
  motorway: "road", trunk: "road", primary: "road", secondary: "road", tertiary: "road", minor: "road", service: "road",
  busway: "road", raceway: "road", path: "trail", track: "trail", rail: "rail",
};
const LANDUSE: Record<string, Layer> = {
  residential: "built", suburb: "built", neighbourhood: "built", commercial: "built", retail: "built", industrial: "built",
};
const COVER: Record<string, Layer> = { wood: "wood", rock: "rock", wetland: "wet" };
const NAMED: Record<string, true> = {
  transportation_name: true, waterway: true, water_name: true, mountain_peak: true, poi: true, place: true, park: true,
};

export const lngScale = (lat: number) => 111320 * Math.cos((lat * Math.PI) / 180);
export const LAT_SCALE = 110574;

/** Shortest signed longitude difference, so that maps can cross the date line. */
const lngDelta = (a: number, b: number) => ((((a - b + 540) % 360) + 360) % 360) - 180;

export const wrapLng = (lng: number) => lngDelta(lng, 0);

export function toCell(origin: LngLat, p: LngLat): { row: number; col: number; index: number } | null {
  const col = Math.floor((lngDelta(p.lng, origin.lng) * lngScale(origin.lat) + HALF) / CELL);
  const row = Math.floor((HALF - (p.lat - origin.lat) * LAT_SCALE) / CELL);
  return row < 0 || col < 0 || row >= N || col >= N ? null : { row, col, index: row * N + col };
}

/** Centre of a cell; row and col may be fractional. */
export function toLngLat(origin: LngLat, row: number, col: number): LngLat {
  return {
    lng: origin.lng + ((col + 0.5) * CELL - HALF) / lngScale(origin.lat),
    lat: origin.lat + (HALF - (row + 0.5) * CELL) / LAT_SCALE,
  };
}

const tileX = (lng: number, n: number) => ((lng + 180) / 360) * n;
const tileY = (lat: number, n: number) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;

/** Tiles that cover the map. `x` keeps counting past the date line; `column` is the number to request. */
export function tilesFor(origin: LngLat, z: number, margin = 0): { x: number; y: number; column: number }[] {
  const n = 2 ** z;
  const dx = HALF / lngScale(origin.lat);
  const dy = HALF / LAT_SCALE;
  const x0 = Math.floor(tileX(origin.lng - dx, n) - margin);
  const x1 = Math.floor(tileX(origin.lng + dx, n) + margin);
  const y0 = Math.floor(tileY(origin.lat + dy, n) - margin);
  const y1 = Math.floor(tileY(origin.lat - dy, n) + margin);
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y, column: ((x % n) + n) % n });
  return out;
}

function kindOf(layer: string, p: Record<string, unknown>): Layer | null {
  const c = String(p.class ?? "");
  switch (layer) {
    case "transportation":
      return p.brunnel === "tunnel" ? null : (TRANSPORT[c] ?? null);
    case "waterway":
      return "stream";
    case "water":
      return "water";
    case "landcover":
      return COVER[c] ?? null;
    case "landuse":
      return LANDUSE[c] ?? null;
  }
  return null;
}

/** Sets every 25 m pixel on a segment. End points are truncated to whole pixels first, as in the training code. */
function drawLine(px: Uint8Array, ax: number, ay: number, bx: number, by: number, value: number, visit?: (i: number) => void) {
  if (Math.max(ax, bx) < 0 || Math.max(ay, by) < 0 || Math.min(ax, bx) >= SIZE || Math.min(ay, by) >= SIZE) return;
  const x0 = Math.trunc(ax), y0 = Math.trunc(ay);
  const dx = Math.trunc(bx) - x0, dy = Math.trunc(by) - y0;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(x0 + (dx * s) / steps);
    const y = Math.round(y0 + (dy * s) / steps);
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
    px[y * SIZE + x] = value;
    visit?.((y >> 2) * N + (x >> 2));
  }
}

/** Fills one ring including its outline. Holes are drawn afterwards with value 0. */
function fillRing(px: Uint8Array, r: number[][], value: number) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of r) {
    lo = Math.min(lo, p[1]);
    hi = Math.max(hi, p[1]);
  }
  for (let y = Math.max(0, Math.floor(lo)); y <= Math.min(SIZE - 1, Math.floor(hi)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      if (a[1] <= y + 0.5 !== b[1] <= y + 0.5) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = Math.max(0, Math.ceil(xs[i] - 0.5));
      const to = Math.min(SIZE - 1, Math.floor(xs[i + 1] - 0.5));
      if (to >= from) px.fill(value, y * SIZE + from, y * SIZE + to + 1);
    }
  }
  for (let i = 0; i < r.length; i++) {
    const b = r[(i + 1) % r.length];
    drawLine(px, r[i][0], r[i][1], b[0], b[1], value);
  }
}

/** Twice the signed area; tiles store holes with the opposite sign to outer rings. */
function signedArea(r: number[][]): number {
  let sum = 0;
  for (let i = 0; i < r.length; i++) {
    const b = r[(i + 1) % r.length];
    sum += r[i][0] * b[1] - b[0] * r[i][1];
  }
  return sum;
}

export class Rasteriser {
  private px = Object.fromEntries([...LINES, ...AREAS].map((k) => [k, new Uint8Array(SIZE * SIZE)])) as Record<Layer, Uint8Array>;
  private places = new Map<string, { name: string; kind: string; cells: Set<number> }>();
  private scale: number;

  constructor(private origin: LngLat) {
    this.scale = lngScale(origin.lat);
  }

  add(tx: number, ty: number, data: ArrayBuffer | Uint8Array) {
    if (data.byteLength === 0) return;
    const n = 2 ** Z_VECTOR;
    const tile = new VectorTile(new PbfReader(data));
    const project = (x: number, y: number, extent: number): [number, number] => {
      const lng = ((tx + x / extent) / n) * 360 - 180;
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + y / extent)) / n))) * 180) / Math.PI;
      return [
        (((lng - this.origin.lng) * this.scale + HALF) / CELL) * SS,
        ((HALF - (lat - this.origin.lat) * LAT_SCALE) / CELL) * SS,
      ];
    };
    for (const name of Object.keys(tile.layers)) {
      const layer = tile.layers[name];
      const named = NAMED[name] === true;
      for (let i = 0; i < layer.length; i++) {
        const f = layer.feature(i);
        const kind = kindOf(name, f.properties);
        // both the Latin and the local name, since messages arrive in either script
        const labels = named ? new Set([f.properties["name:latin"], f.properties["name:nonlatin"], f.properties.name].filter(Boolean).map(String)) : NONE;
        if (!kind && !labels.size) continue;
        const rings = f.loadGeometry().map((r) => r.map((p) => project(p.x, p.y, layer.extent)));
        let visit: ((c: number) => void) | undefined;
        if (labels.size) {
          const targets = [...labels].map((label) => {
            const key = `${name}:${label}`;
            let place = this.places.get(key);
            if (!place) this.places.set(key, (place = { name: label, kind: name, cells: new Set() }));
            return place.cells;
          });
          visit = (c) => {
            for (const cells of targets) cells.add(c);
          };
        }
        if (f.type === 1) {
          for (const r of rings) for (const [x, y] of r) if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) visit?.((Math.floor(y) >> 2) * N + (Math.floor(x) >> 2));
        } else if (f.type === 2) {
          const px = kind ? this.px[kind] : SCRATCH;
          for (const r of rings) for (let k = 0; k + 1 < r.length; k++) drawLine(px, r[k][0], r[k][1], r[k + 1][0], r[k + 1][1], 1, visit);
        } else if (kind) {
          const outer = Math.sign(signedArea(rings[0]));
          for (const r of rings) fillRing(this.px[kind], r, Math.sign(signedArea(r)) === outer ? 1 : 0);
        }
      }
    }
  }

  finish(): { layers: Record<Layer, Float32Array>; places: Place[] } {
    const layers = {} as Record<Layer, Float32Array>;
    for (const k of [...LINES, ...AREAS]) {
      const out = (layers[k] = new Float32Array(N * N));
      const src = this.px[k];
      const line = (LINES as readonly string[]).includes(k);
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (src[y * SIZE + x]) {
        const c = (y >> 2) * N + (x >> 2);
        if (line) out[c] = 1;
        else out[c] += 1 / (SS * SS);
      }
    }
    const places = [...this.places.values()].filter((p) => p.cells.size > 0).map((p) => ({ name: p.name, kind: p.kind, cells: [...p.cells] }));
    return { layers, places };
  }
}
const NONE: ReadonlySet<string> = new Set();
const SCRATCH = new Uint8Array(SIZE * SIZE);

/** Samples elevation tiles (row-major metres, 256 px each) at the centre of every cell. */
export function sampleDem(origin: LngLat, tiles: Map<string, Float32Array>): Float32Array {
  const n = 256 * 2 ** Z_DEM;
  const out = new Float32Array(N * N);
  const at = (x: number, y: number) => {
    const t = tiles.get(`${Math.floor(x / 256)}/${Math.floor(y / 256)}`);
    return t ? t[(y & 255) * 256 + (x & 255)] : 0;
  };
  const scale = lngScale(origin.lat);
  for (let r = 0; r < N; r++) {
    const py = tileY(origin.lat + (HALF - (r + 0.5) * CELL) / LAT_SCALE, n) - 0.5;
    const y = Math.floor(py);
    const fy = py - y;
    for (let c = 0; c < N; c++) {
      const px = tileX(origin.lng + ((c + 0.5) * CELL - HALF) / scale, n) - 0.5;
      const x = Math.floor(px);
      const fx = px - x;
      out[r * N + c] = (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy;
    }
  }
  return out;
}

export { Z_VECTOR, Z_DEM };
