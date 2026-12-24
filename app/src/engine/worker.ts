/** Owns the terrain grid and every heavy computation, off the main thread. */
import { CELL, type Grid, type LngLat, N, Rasteriser, sampleDem, tilesFor, toCell, Z_DEM, Z_VECTOR } from "./grid";
import { CLUE_LIMIT } from "./limits";
import { applySearches, areaBefore, assign, type Assignment, believe, type Category, combine, type Conditions, distanceQuantiles, onRings, radial, type Segment, segments, type Setting, travelTimes } from "./search";
import type { StepperRequest } from "./stepper";
import { markBits, Policy, prepare, sampleWalks, staticMap, type Terrain, type WalkInput, type WalkWeights } from "./walk";

const M = N * N;
const CACHE = "homeward-tiles";
const DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium";

/** The person passed at least one of these cells. */
export type Clue = { id: string; cells: number[]; trust: number };
export type Search = { id: string; cells: number[]; pod: number };
export type Query = { category: Category; setting: Setting; hours: number | null; clues: Clue[]; searches: Search[] };

export type AreaInfo = {
  dem: Float32Array;
  places: { name: string; kind: string }[];
  setting: Setting;
  missingTiles: number;
  wayShare: number;
  onWater: boolean;
  low: number;
  high: number;
};

export type Result = {
  homeward: Float32Array;
  rings: Float32Array;
  /** Share of the probability that searches so far have ruled out. */
  cleared: number;
  /** False when no modelled walk passes all clues, so at least one of them has to be wrong. */
  cluesFit: boolean;
  segments: Segment[];
  /** Published 25, 50, 75 and 95 % distances in km. */
  quantiles: [number, number, number, number];
  borrowed: boolean;
  reachKm: number | null;
  walkers: { path: Float32Array; stop: Uint16Array; count: number; steps: number };
  ms: number;
};

export type Why = { walkers: number; total: number; lift: number; onWay: number; onStream: number; offTrail: number; via: { name: string; share: number }[]; drop: number; places: string[] };

export type Request =
  | { type: "init"; weights: WalkWeights; still: number[]; blend: number }
  | { type: "load"; origin: LngLat }
  | { type: "save" }
  | { type: "query"; query: Query }
  | { type: "assign"; start: number; teams: number; conditions: Conditions }
  | { type: "why"; segment: number }
  | { type: "resolve"; name: string }
  | { type: "replay"; find: LngLat };

let weights: WalkWeights;
let still: number[];
let stillMap: Float32Array;
let blend = 0;
let grid: Grid;
let terrain: Terrain;
let policies: Policy[] = [];
let steppers: Worker[] = [];
let ticket = 0;
let origin: LngLat;
let last: Result;
let planet: string | null = null;

const SPEED: Record<Category, number> = { hiker: 3.5, hunter: 3.5, despondent: 3, unknown: 3.5, autism: 3, dementia: 2.5, child: 2.5 }; // km/h upper pace, assumption
const DISPLAY = 16000;

/** Vector tile addresses contain a build date. Stored tiles must stay usable after the next build, so the key leaves it out. */
export const tileKey = (url: string) => url.replace(/\/planet\/[^/]+\//, "/planet/any/");

async function tile(url: string, store: Cache | null): Promise<ArrayBuffer | null> {
  const key = tileKey(url);
  const hit = await store?.match(key);
  if (hit) return hit.arrayBuffer();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 204 || res.status === 404) {
        await store?.put(key, new Response(new ArrayBuffer(0)));
        return new ArrayBuffer(0);
      }
      if (res.ok) {
        await store?.put(key, res.clone());
        return await res.arrayBuffer();
      }
    } catch {
      if (!navigator.onLine) return null;
    }
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 400 * (attempt + 1));
    await promise;
  }
  return null;
}

/** Sends one request to every stepper and waits for all answers. */
function stepAll(request: (type: number) => Omit<StepperRequest, "id">): Promise<Float32Array[][]> {
  return Promise.all(steppers.map((stepper, type) => {
    const id = ticket++;
    const { promise, resolve, reject } = Promise.withResolvers<Float32Array[]>();
    const done = new AbortController();
    stepper.addEventListener("message", ({ data }) => {
      if (data.id !== id) return;
      done.abort();
      resolve(data.ends);
    }, { signal: done.signal });
    stepper.addEventListener("error", (e) => {
      done.abort();
      reject(new Error(e.message || "The walk calculation stopped."));
    }, { signal: done.signal });
    stepper.postMessage({ id, ...request(type) });
    return promise;
  }));
}

/** The walk over all types: result [c] is the chance of ending in each cell having passed exactly the marks in c. */
async function walkAll(input: WalkInput): Promise<Float32Array[]> {
  const [first, ...rest] = await stepAll(() => ({ input }));
  for (const ends of rest) ends.forEach((p, c) => {
    const sum = first[c];
    for (let i = 0; i < M; i++) sum[i] += p[i];
  });
  return first;
}

async function pooled<T>(items: T[], width: number, run: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < items.length) await run(items[next++]);
  }));
}

/** The tile address contains a build date, so the last one seen is remembered for offline use. */
async function planetUrl(store: Cache | null): Promise<string> {
  if (planet) return planet;
  const index = "https://tiles.openfreemap.org/planet";
  try {
    const res = await fetch(index);
    if (res.ok) {
      await store?.put(index, res.clone());
      return (planet = (await res.json()).tiles[0] as string);
    }
  } catch {
    /* offline: fall through to the stored copy */
  }
  const hit = await store?.match(index);
  if (!hit) throw new Error("Map data is not reachable and this area has not been saved.");
  return (planet = (await hit.json()).tiles[0] as string);
}

async function decodeDem(data: ArrayBuffer): Promise<Float32Array> {
  const bitmap = await createImageBitmap(new Blob([data]), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const canvas = new OffscreenCanvas(256, 256);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const px = ctx.getImageData(0, 0, 256, 256).data;
  const out = new Float32Array(256 * 256);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  return out;
}

async function load(at: LngLat): Promise<AreaInfo> {
  const store = "caches" in self ? await caches.open(CACHE) : null;
  const template = await planetUrl(store);
  const raster = new Rasteriser(at);
  const dem = new Map<string, Float32Array>();
  const jobs = [
    ...tilesFor(at, Z_DEM, 1 / 256).map((t) => ({ ...t, dem: true })),
    ...tilesFor(at, Z_VECTOR).map((t) => ({ ...t, dem: false })),
  ];
  let done = 0;
  let missingTiles = 0;
  await pooled(jobs, 6, async (j) => {
    const data = await tile(j.dem ? `${DEM_URL}/${Z_DEM}/${j.column}/${j.y}.png` : template.replace("{z}", `${Z_VECTOR}`).replace("{x}", `${j.column}`).replace("{y}", `${j.y}`), store);
    if (!data) missingTiles++;
    else if (j.dem) {
      if (data.byteLength) dem.set(`${j.x}/${j.y}`, await decodeDem(data));
    } else raster.add(j.x, j.y, data);
    self.postMessage({ progress: ++done / jobs.length, bytes: data?.byteLength ?? 0 });
  });
  if (missingTiles > jobs.length / 2) throw new Error("Most map tiles could not be loaded. Check the connection and try again.");
  origin = at;
  grid = { origin: at, dem: sampleDem(at, dem), missingTiles, ...raster.finish() };
  terrain = prepare(grid);
  stillMap = staticMap(terrain, still);
  policies = weights.mix.map((_, k) => new Policy(terrain, weights, k));
  if (!steppers.length) steppers = weights.mix.map(() => new Worker(new URL("./stepper.ts", import.meta.url), { type: "module" }));
  await stepAll((type) => ({ grid: { ...grid, places: [] }, weights, type }));

  const mid = (N / 2) * N + N / 2;
  let built = 0, ways = 0, relief = 0, n = 0, low = Infinity, high = -Infinity;
  for (let r = N / 2 - 30; r < N / 2 + 30; r++) for (let c = N / 2 - 30; c < N / 2 + 30; c++) {
    const i = r * N + c;
    built += grid.layers.built[i];
    ways += terrain.way[i];
    relief += terrain.slope[i];
    low = Math.min(low, grid.dem[i]);
    high = Math.max(high, grid.dem[i]);
    n++;
  }
  const setting: Setting = built / n > 0.3 ? "urban" : relief / n > 0.16 ? "mountain" : "flat";
  return {
    dem: grid.dem,
    places: grid.places.map(({ name, kind }) => ({ name, kind })),
    setting, missingTiles, wayShare: ways / n, low, high,
    onWater: grid.layers.water[mid] > 0.5,
  };
}

/** Stores the overview tiles of the area too, so the map can be moved and zoomed without a connection. */
async function save(): Promise<boolean> {
  if (!("caches" in self)) return false;
  const store = await caches.open(CACHE);
  const template = await planetUrl(store);
  const urls: string[] = [];
  for (let z = 7; z < Z_VECTOR; z++) for (const t of tilesFor(origin, z)) {
    urls.push(template.replace("{z}", `${z}`).replace("{x}", `${t.column}`).replace("{y}", `${t.y}`));
    if (z < Z_DEM) urls.push(`${DEM_URL}/${z}/${t.column}/${t.y}.png`);
  }
  let ok = true;
  await pooled(urls, 4, async (url) => {
    if (!(await tile(url, store))) ok = false;
  });
  return ok && grid.missingTiles === 0;
}

/** The cells and their direct neighbours, because places are only known to about one cell. */
function around(cells: number[]): Uint8Array {
  const mask = new Uint8Array(M);
  for (const cell of cells) {
    const y = (cell / N) | 0;
    const x = cell % N;
    for (let a = Math.max(0, y - 1); a <= Math.min(N - 1, y + 1); a++) for (let b = Math.max(0, x - 1); b <= Math.min(N - 1, x + 1); b++) mask[a * N + b] = 1;
  }
  return mask;
}

function normalise(p: Float32Array): number {
  let total = 0;
  for (let i = 0; i < M; i++) total += p[i];
  if (total > 0) for (let i = 0; i < M; i++) p[i] /= total;
  return total;
}

async function query(q: Query): Promise<Result> {
  const t0 = performance.now();
  const start = new Float32Array(M);
  for (const r of [N / 2 - 1, N / 2]) for (const c of [N / 2 - 1, N / 2]) start[r * N + c] = 0.25;
  const { km, borrowed } = distanceQuantiles(q.category, q.setting);
  const reachKm = q.hours === null ? null : Math.max(0.5, q.hours * SPEED[q.category]);
  const maxSteps = reachKm === null ? weights.steps : Math.max(3, Math.ceil((reachKm * 1000) / 115));

  const w = radial(km);
  const clues = q.clues.slice(-CLUE_LIMIT);
  const marks = clues.map((c) => around(c.cells));
  const ends = await walkAll({ start, maxSteps, marks });
  const walked = ends[0].map((_, i) => ends.reduce((sum, e) => sum + e[i], 0));
  const rings = onRings(null, w);
  const learned = combine(walked, stillMap, w);
  const base = new Float32Array(M);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = r * N + c;
    if (reachKm !== null && Math.hypot(r + 0.5 - N / 2, c + 0.5 - N / 2) * CELL > reachKm * 1000 + 150) rings[i] = 0;
    else base[i] = (1 - blend) * learned[i] + blend * rings[i];
  }
  normalise(rings);
  normalise(base);

  const belief = believe(base, ends, clues.map((c) => c.trust));
  const { map, cleared } = applySearches(belief.map, q.searches);

  // Display walks are drawn from the policy, then re-drawn in proportion to the final map so that they show the same belief.
  const steps = Math.min(weights.steps, maxSteps);
  let seed = 7;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const raw = sampleWalks(policies, weights.steps, start, DISPLAY * 2, random);
  const stride = (weights.steps + 1) * 2;
  const bits = markBits(marks);
  const missed = new Float32Array(M).fill(1);
  for (const search of q.searches) for (const i of search.cells) missed[i] *= 1 - search.pod;
  const chance = new Float64Array(DISPLAY * 2);
  let sum = 0;
  for (let n = 0; n < chance.length; n++) {
    const e = Math.min(raw.stop[n], steps);
    let end = 0;
    let passed = 0;
    for (let s = 0; s <= e; s++) {
      end = Math.round(raw.path[n * stride + s * 2]) * N + Math.round(raw.path[n * stride + s * 2 + 1]);
      passed |= bits[end];
    }
    const fit = belief.sets.reduce((f, k) => f + ((passed & k.bits) === k.bits ? k.weight / k.chance : 0), 0);
    chance[n] = (fit * missed[end] * base[end]) / (walked[end] + 1e-9);
    sum += chance[n];
  }
  const path = new Float32Array(DISPLAY * (steps + 1) * 2);
  const stop = new Uint16Array(DISPLAY);
  let pick = random() / DISPLAY, acc = 0, src = -1;
  for (let n = 0; n < DISPLAY; n++) {
    while (acc <= pick && src < chance.length - 1) acc += chance[++src] / sum;
    path.set(raw.path.subarray(src * stride, src * stride + (steps + 1) * 2), n * (steps + 1) * 2);
    stop[n] = Math.min(raw.stop[src], steps);
    pick += 1 / DISPLAY;
  }

  last = {
    homeward: map, rings: applySearches(rings, q.searches).map, cleared, cluesFit: belief.allFit,
    segments: segments(map, grid), quantiles: km, borrowed, reachKm,
    walkers: { path, stop, count: DISPLAY, steps }, ms: performance.now() - t0,
  };
  return last;
}

function why(id: number): Why {
  const segment = last.segments[id];
  const inside = new Uint8Array(M);
  for (const i of segment.cells) inside[i] = 1;
  const { path, stop, count, steps } = last.walkers;
  const names = new Map<number, string>();
  for (const p of grid.places) if (p.kind === "transportation_name" || p.kind === "waterway") for (const c of p.cells) names.set(c, p.name);
  const used = new Map<string, number>();
  let walkers = 0, onWay = 0, onStream = 0, all = 0;
  for (let n = 0; n < count; n++) {
    const b = n * (steps + 1) * 2;
    const cellAt = (s: number) => Math.round(path[b + s * 2]) * N + Math.round(path[b + s * 2 + 1]);
    if (!inside[cellAt(stop[n])]) continue;
    walkers++;
    const seen = new Set<string>();
    for (let s = 0; s <= stop[n]; s++) {
      const c = cellAt(s);
      all++;
      if (terrain.way[c]) onWay++;
      else if (grid.layers.stream[c]) onStream++;
      const name = names.get(c);
      if (name) seen.add(name);
    }
    for (const name of seen) used.set(name, (used.get(name) ?? 0) + 1);
  }
  let ring = 0;
  let height = 0;
  for (const i of segment.cells) {
    ring += last.rings[i];
    height += grid.dem[i] / segment.cells.length;
  }
  const places = grid.places.filter((p) => p.cells.some((c) => inside[c])).sort((a, b) => a.cells.length - b.cells.length).map((p) => p.name);
  return {
    walkers, total: count, lift: segment.p / Math.max(ring, 1e-9),
    onWay: onWay / Math.max(all, 1), onStream: onStream / Math.max(all, 1), offTrail: 1 - (onWay + onStream) / Math.max(all, 1),
    via: [...used].map(([name, k]) => ({ name, share: k / walkers })).filter((v) => v.share >= 0.15).sort((a, b) => b.share - a.share).slice(0, 3),
    drop: height - grid.dem[(N / 2) * N + N / 2], places: [...new Set(places)].slice(0, 4),
  };
}

const simplify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\b(the|el|la|los|las)\b/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().normalize("NFC");

/** Finds a feature on the loaded map whose name matches the words of a message. */
function resolve(name: string): { name: string; cells: number[] } | null {
  const want = simplify(name);
  if (want.length < 2) return null;
  let best: { score: number; place: Grid["places"][number] } | null = null;
  for (const place of grid.places) {
    const have = simplify(place.name);
    if (!have) continue;
    const a = new Set(want.split(" "));
    const b = new Set(have.split(" "));
    const shared = [...a].filter((w) => b.has(w)).length;
    // One name inside the other counts only when it covers most of it: "the lake" is not "Lake Road".
    const inside = want.includes(have) || have.includes(want);
    const cover = Math.min(have.length, want.length) / Math.max(have.length, want.length);
    const score = have === want ? 2 : inside && cover >= 0.55 && Math.min(have.length, want.length) > 2 ? 1 + cover : shared / Math.max(a.size, b.size);
    const near = Math.min(...place.cells.map((c) => Math.hypot(((c / N) | 0) - N / 2, (c % N) - N / 2)));
    const total = score - near / 2000;
    if (score >= 0.6 && (!best || total > best.score)) best = { score: total, place };
  }
  return best && { name: best.place.name, cells: best.place.cells };
}

export type Reply = {
  init: null;
  load: AreaInfo;
  save: boolean;
  query: Result;
  assign: Assignment[];
  why: Why;
  resolve: { name: string; cells: number[] } | null;
  replay: { cell: number; homeward: number; rings: number };
};

async function handle(m: Request): Promise<Reply[keyof Reply]> {
  switch (m.type) {
    case "init":
      weights = m.weights;
      still = m.still;
      blend = m.blend;
      return null;
    case "load":
      return load(m.origin);
    case "save":
      return save();
    case "query":
      return query(m.query);
    case "assign":
      return assign(last.segments, travelTimes(grid, m.start), m.teams, m.conditions);
    case "why":
      return why(m.segment);
    case "resolve":
      return resolve(m.name);
    case "replay": {
      const cell = toCell(origin, m.find)!.index;
      return { cell, homeward: areaBefore(last.homeward, cell), rings: areaBefore(last.rings, cell) };
    }
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; request: Request }>) => {
  const { id, request } = e.data;
  try {
    self.postMessage({ id, value: await handle(request) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
