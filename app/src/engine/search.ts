/** From a walk result to a search map, evidence updates, search segments and team assignments. */
import { CELL, type Grid, N, toLngLat, type LngLat } from "./grid";

const M = N * N;

export type Category = "hiker" | "dementia" | "child" | "autism" | "hunter" | "despondent" | "unknown";
export type Setting = "mountain" | "flat" | "dry" | "urban";

/**
 * 25/50/75/95 % distances (km) between planning point and find.
 * Hiker: Koester 2008 in Sava et al. 2015, table 1. Dementia: US Land SAR Addendum, table G-2.
 * Child and autism: Koester 2020, table 3.
 */
const DISTANCE: Record<"hiker" | "dementia" | "child" | "autism", Partial<Record<Setting, [number, number, number, number]>> & { mountain: [number, number, number, number] }> = {
  hiker: { mountain: [0.7, 1.9, 3.6, 11.3], flat: [0.4, 1.1, 2.0, 6.1], dry: [1.0, 2.0, 4.0, 11.9] },
  dementia: { mountain: [0.3, 0.8, 1.9, 8.3], flat: [0.3, 1.0, 2.4, 12.8], urban: [0.3, 1.1, 3.2, 12.6] },
  child: { mountain: [0.3, 0.9, 2.4, 11.3], dry: [0.8, 2.4, 4.0, 9.7], urban: [0.2, 0.5, 1.6, 5.2] },
  autism: { mountain: [0.4, 0.9, 2.3, 8.0], urban: [0.4, 1.0, 2.1, 6.4] },
};

export function distanceQuantiles(category: Category, setting: Setting): { km: [number, number, number, number]; borrowed: boolean } {
  const known = category === "dementia" || category === "child" || category === "autism" || category === "hiker";
  const table = DISTANCE[known ? category : "hiker"];
  return { km: table[setting] ?? table.mountain, borrowed: !known || table[setting] === undefined };
}

// Same distance bins as research_model/evaluate.py
const BINS = 40;
const EDGE = new Float64Array(BINS);
for (let i = 1; i < BINS; i++) EDGE[i] = 150 * (18200 / 150) ** ((i - 1) / (BINS - 1));
const BIN = new Uint8Array(M);
const BIN_CELLS = new Float64Array(BINS);
for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  const d = Math.max(38, Math.hypot(c + 0.5 - N / 2, r + 0.5 - N / 2) * CELL);
  let b = BINS - 1;
  while (EDGE[b] > d) b--;
  BIN[r * N + c] = b;
  BIN_CELLS[b]++;
}
/** Share of each ring that lies on the square map. */
const INSIDE = BIN_CELLS.map((n, b) => Math.min(1, (n * CELL * CELL) / (Math.PI * ((b + 1 < BINS ? EDGE[b + 1] : 18200) ** 2 - EDGE[b] ** 2))));

function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x < 0 ? -y : y;
}

/** Probability of each distance bin from a lognormal through the published quantiles. */
export function radial(km: readonly number[]): Float64Array {
  const z = [-0.6745, 0, 0.6745, 1.6449];
  const l = km.map((k) => Math.log(k * 1000));
  const mz = z.reduce((a, b) => a + b) / 4;
  const ml = l.reduce((a, b) => a + b) / 4;
  let zz = 0;
  let zl = 0;
  for (let i = 0; i < 4; i++) {
    zz += (z[i] - mz) ** 2;
    zl += (z[i] - mz) * (l[i] - ml);
  }
  const sd = zl / zz;
  const mu = ml - sd * mz;
  const w = new Float64Array(BINS);
  let prev = 0;
  let total = 0;
  for (let b = 0; b < BINS; b++) {
    const edge = b + 1 < BINS ? EDGE[b + 1] : 18200;
    const cdf = 0.5 * (1 + erf((Math.log(edge) - mu) / sd / Math.SQRT2));
    w[b] = (cdf - prev + 1e-5) * INSIDE[b];
    prev = cdf;
    total += w[b];
  }
  return w.map((v) => v / total);
}

/** Keeps the distance distribution and lets the walk choose the place inside each distance band. */
export function onRings(walked: Float32Array | null, w: Float64Array, uniform = 0.1): Float32Array {
  const mass = new Float64Array(BINS);
  if (walked) for (let i = 0; i < M; i++) mass[BIN[i]] += walked[i];
  const out = new Float32Array(M);
  let total = 0;
  for (let i = 0; i < M; i++) {
    const b = BIN[i];
    const even = 1 / BIN_CELLS[b];
    const inside = walked && mass[b] > 1e-12 ? walked[i] / mass[b] : even;
    total += out[i] = w[b] * ((1 - uniform) * inside + uniform * even);
  }
  for (let i = 0; i < M; i++) out[i] /= total;
  return out;
}

/** The final terrain map: geometric mean of the walk and the static model, put back on the distances they share. */
export function combine(walked: Float32Array, still: Float32Array, w: Float64Array): Float32Array {
  const a = onRings(walked, w);
  const b = onRings(still, w);
  return onRings(a.map((v, i) => Math.sqrt(v * b[i])), w, 0);
}

export type Belief = {
  map: Float32Array;
  /** Weight and probability of every set of clues taken as true, as [bits, weight, chance a walk passes them]. */
  sets: { bits: number; weight: number; chance: number }[];
  /** False when no walk passes all clues, so at least one of them has to be wrong. */
  allFit: boolean;
};

/**
 * Belief given clues that may each be wrong. A true clue means the walk passed its place; a false one says nothing.
 * `ends[c]` is the chance of ending in each cell having passed exactly the clues in c. `base` is the map without clues.
 */
export function believe(base: Float32Array, ends: Float32Array[], trust: number[]): Belief {
  const all = new Float64Array(M);
  for (const e of ends) for (let i = 0; i < M; i++) all[i] += e[i];
  const map = new Float32Array(M);
  const sets: Belief["sets"] = [];
  for (let bits = 0; bits < ends.length; bits++) {
    const joint = new Float64Array(M);
    let chance = 0;
    for (let c = 0; c < ends.length; c++) if ((c & bits) === bits) for (let i = 0; i < M; i++) joint[i] += ends[c][i];
    // the distance statistics and the static model act on where a walk ends
    for (let i = 0; i < M; i++) chance += joint[i] = bits === 0 ? base[i] : all[i] > 0 ? (joint[i] / all[i]) * base[i] : 0;
    if (chance < 1e-9) continue;
    const weight = trust.reduce((w, t, k) => w * (bits & (1 << k) ? t : 1 - t), 1);
    sets.push({ bits, weight, chance });
    for (let i = 0; i < M; i++) map[i] += (weight * joint[i]) / chance;
  }
  const total = sets.reduce((s, q) => s + q.weight, 0);
  for (let i = 0; i < M; i++) map[i] /= total;
  for (const q of sets) q.weight /= total;
  return { map, sets, allFit: sets.some((q) => q.bits === ends.length - 1) };
}

/** Bayes update for searched ground. `pod` is the chance the team would have seen the person had they been in the cell. */
export function applySearches(prior: Float32Array, searches: { cells: ArrayLike<number>; pod: number }[]): { map: Float32Array; cleared: number } {
  const map = Float32Array.from(prior);
  for (const s of searches) for (let k = 0; k < s.cells.length; k++) map[s.cells[k]] *= 1 - s.pod;
  let total = 0;
  for (let i = 0; i < M; i++) total += map[i];
  if (total <= 0) return { map: Float32Array.from(prior), cleared: 0 };
  for (let i = 0; i < M; i++) map[i] /= total;
  return { map, cleared: 1 - total };
}

export type Segment = { id: number; cells: Int32Array; p: number; row: number; col: number; walkability: number };

/**
 * Splits the most likely ground into segments a team can search. Regions grow from probability peaks and
 * roads, trails and streams act as fences, because a boundary has to be recognisable on the ground.
 */
export function segments(map: Float32Array, grid: Grid, target = 30, count = 60): Segment[] {
  const { layers: g, dem } = grid;
  const order = Array.from({ length: M }, (_, i) => i).filter((i) => g.water[i] < 0.5 && map[i] > 1e-7).sort((a, b) => map[b] - map[a]);
  const owner = new Int32Array(M).fill(-1);
  const out: Segment[] = [];
  let id = -1;
  for (const seed of order) {
    if (out.length >= count) break;
    if (owner[seed] >= 0) continue;
    id++;
    const cells = [seed];
    owner[seed] = id;
    const front = new Map<number, number>();
    const push = (i: number) => {
      const y = (i / N) | 0;
      const x = i % N;
      for (const [dy, dx] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const r = y + dy;
        const c = x + dx;
        const j = r * N + c;
        if (r < 0 || c < 0 || r >= N || c >= N || owner[j] >= 0 || g.water[j] >= 0.5) continue;
        const fence = Math.max(g.road[i], g.trail[i], g.stream[i]);
        const spread = Math.hypot(r - ((seed / N) | 0), c - (seed % N));
        front.set(j, Math.log(map[j] + 1e-9) - 0.35 * spread - 1.2 * fence - Math.abs(dem[j] - dem[i]) / 60);
      }
    };
    push(seed);
    while (cells.length < target && front.size) {
      let best = -1;
      let top = -Infinity;
      for (const [j, v] of front) if (v > top) {
        top = v;
        best = j;
      }
      front.delete(best);
      owner[best] = id;
      cells.push(best);
      push(best);
    }
    if (cells.length < 6) continue; // a leftover sliver, too small to assign
    let p = 0, row = 0, col = 0, rough = 0;
    for (const i of cells) {
      p += map[i];
      row += (i / N) | 0;
      col += i % N;
      rough += 1 - 0.45 * g.wood[i] - 0.25 * g.rock[i] - Math.min(0.5, Math.abs(dem[Math.min(M - 1, i + 1)] - dem[i]) / 100);
    }
    out.push({ id, cells: Int32Array.from(cells), p, row: row / cells.length, col: col / cells.length, walkability: Math.max(0.25, rough / cells.length) });
  }
  return out.sort((a, b) => b.p - a.p).map((s, id) => ({ ...s, id }));
}

export type Conditions = { night: boolean; hours: number; people: number };

/** Effective sweep width for an adult-sized target: 64 m by day, 22 m at night (Koester 2020). */
const SWEEP = { day: 64, night: 22 };
const SEARCH_SPEED = 1400; // metres per hour while searching, same source

/** Exponential detection: the conservative standard for a sweep that is not perfectly even. */
export function detection(segment: Segment, hours: number, people: number, night: boolean): number {
  const effort = (night ? SWEEP.night : SWEEP.day) * segment.walkability * SEARCH_SPEED * Math.max(0, hours) * people;
  return 1 - Math.exp(-effort / (segment.cells.length * CELL * CELL));
}

export type Assignment = { team: number; segment: Segment; travel: number; hours: number; pod: number; pos: number };

/** Walking time in hours from a start cell to every cell, faster on roads and trails. */
export function travelTimes(grid: Grid, start: number): Float32Array {
  const { layers: g, dem } = grid;
  const time = new Float32Array(M).fill(Infinity);
  const heap: [number, number][] = [[0, start]];
  time[start] = 0;
  while (heap.length) {
    const [t, i] = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let k = 0; ; ) {
        const l = 2 * k + 1;
        if (l >= heap.length) break;
        const m = l + 1 < heap.length && heap[l + 1][0] < heap[l][0] ? l + 1 : l;
        if (heap[k][0] <= heap[m][0]) break;
        [heap[k], heap[m]] = [heap[m], heap[k]];
        k = m;
      }
    }
    if (t > time[i]) continue;
    const y = (i / N) | 0;
    const x = i % N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dy && !dx) || y + dy < 0 || x + dx < 0 || y + dy >= N || x + dx >= N) continue;
      const j = (y + dy) * N + x + dx;
      if (g.water[j] >= 0.5 && !g.road[j] && !g.trail[j]) continue; // bridges stay open
      const len = Math.hypot(dy, dx) * CELL;
      const slope = (dem[j] - dem[i]) / len;
      const surface = Math.max(g.road[j], g.trail[j]) ? 1 : 0.6 - 0.2 * g.wood[j];
      // rounded like the stored value, otherwise the queue entry looks older than it is
      const nt = Math.fround(t + len / (6000 * Math.exp(-3.5 * Math.abs(slope + 0.05)) * surface));
      if (nt >= time[j]) continue;
      time[j] = nt;
      let k = heap.push([nt, j]) - 1;
      while (k > 0) {
        const up = (k - 1) >> 1;
        if (heap[up][0] <= heap[k][0]) break;
        [heap[up], heap[k]] = [heap[k], heap[up]];
        k = up;
      }
    }
  }
  return time;
}

/**
 * Greedy assignment by gain in probability of success. Gains only shrink as ground is covered, so greedy is
 * guaranteed at least 1 - 1/e of the best possible plan; in practice it is far closer.
 */
export function assign(segs: Segment[], time: Float32Array, teams: number, c: Conditions): Assignment[] {
  const left = new Map(segs.map((s) => [s.id, s]));
  const out: Assignment[] = [];
  for (let team = 0; team < teams; team++) {
    let best: Assignment | null = null;
    for (const segment of left.values()) {
      const travel = time[Math.round(segment.row) * N + Math.round(segment.col)];
      const reach = Number.isFinite(travel) ? travel : Math.min(...Array.from(segment.cells, (i) => time[i]));
      const hours = c.hours - reach;
      if (!(hours > 0.25)) continue;
      const pod = detection(segment, hours, c.people, c.night);
      const pos = pod * segment.p;
      if (!best || pos > best.pos) best = { team, segment, travel: reach, hours, pod, pos };
    }
    if (!best) break;
    left.delete(best.segment.id);
    out.push(best);
  }
  return out;
}

/** Back-and-forth sweep line through a segment, as map coordinates for a phone or handheld GPS. */
export function sweepRoute(segment: Segment, origin: LngLat): LngLat[] {
  const rows = new Map<number, number[]>();
  for (const i of segment.cells) {
    const y = (i / N) | 0;
    rows.set(y, [...(rows.get(y) ?? []), i % N]);
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).flatMap(([y, xs], k) => {
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    const line = [toLngLat(origin, y, lo - 0.4), toLngLat(origin, y, hi + 0.4)];
    return k % 2 ? line.reverse() : line;
  });
}

/** Area (km2) covered before reaching `cell` when ground is searched from most to least likely. */
export function areaBefore(map: Float32Array, cell: number): number {
  let above = 0;
  let same = 0;
  for (let i = 0; i < M; i++) {
    if (map[i] > map[cell]) above++;
    else if (map[i] === map[cell]) same++;
  }
  return ((above + (same - 1) / 2) * CELL * CELL) / 1e6;
}
