/** The learned walk, run forward in the browser. Mirrors research_model/walk.py step for step. */
import { CELL, type Grid, N } from "./grid";

const DIRS = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]] as const;
const OFFSET = DIRS.map(([r, c]) => r * N + c);
const LENGTH = DIRS.map(([r, c]) => Math.hypot(r, c));
const M = N * N;

export const MOVE = ["uphill", "downhill", "steep", "to_road", "to_trail", "to_stream", "to_rail", "water", "to_wood", "to_rock", "to_wet", "to_built", "along_way", "along_stream", "toward_low", "toward_high"] as const;
export const REST = ["on_road", "on_trail", "on_stream", "slope", "low_ground", "high_ground", "near_way", "wood", "rock", "built", "junction"] as const;

export type WalkWeights = {
  steps: number;
  mix: number[];
  move: number[][];
  turn: number[][];
  rest: number[][];
  rest0: number[];
  rest_t: number[];
};

export type Terrain = { grid: Grid; rel: Float32Array; low: Float32Array; high: Float32Array; way: Float32Array; near: Float32Array; slope: Float32Array };

/** Mean over a (2r+1) square, ignoring cells outside the grid. */
function boxMean(src: Float32Array, r: number): Float32Array {
  const sum = new Float64Array((N + 1) * (N + 1));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum[(y + 1) * (N + 1) + x + 1] = src[y * N + x] + sum[y * (N + 1) + x + 1] + sum[(y + 1) * (N + 1) + x] - sum[y * (N + 1) + x];
  const out = new Float32Array(M);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(N, y + r + 1), x0 = Math.max(0, x - r), x1 = Math.min(N, x + r + 1);
    out[y * N + x] = (sum[y1 * (N + 1) + x1] - sum[y0 * (N + 1) + x1] - sum[y1 * (N + 1) + x0] + sum[y0 * (N + 1) + x0]) / ((y1 - y0) * (x1 - x0));
  }
  return out;
}

export function prepare(grid: Grid): Terrain {
  const { dem, layers: g } = grid;
  const mean = boxMean(dem, 5);
  const rel = new Float32Array(M), low = new Float32Array(M), high = new Float32Array(M), way = new Float32Array(M), near = new Float32Array(M), slope = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    rel[i] = (dem[i] - mean[i]) / 50;
    low[i] = Math.min(3, Math.max(0, -rel[i]));
    high[i] = Math.min(3, Math.max(0, rel[i]));
    way[i] = Math.max(g.road[i], g.trail[i]);
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const gy = (dem[((y + 1) % N) * N + x] - dem[((y + N - 1) % N) * N + x]) / 200;
    const gx = (dem[y * N + ((x + 1) % N)] - dem[y * N + ((x + N - 1) % N)]) / 200;
    slope[i] = Math.min(1.5, Math.sqrt(gx * gx + gy * gy + 1e-6)) * 2;
    if (way[i]) for (let r = Math.max(0, y - 2); r <= Math.min(N - 1, y + 2); r++) for (let c = Math.max(0, x - 2); c <= Math.min(N - 1, x + 2); c++) near[r * N + c] = 1;
  }
  return { grid, rel, low, high, way, near, slope };
}

/** Contribution of every move feature for a step from cell i to its neighbour j in direction d. */
export function moveFeatures(t: Terrain, i: number, j: number, d: number, out: Float64Array) {
  const { dem, layers: g } = t.grid;
  const s = Math.max(-1.5, Math.min(1.5, (dem[j] - dem[i]) / (CELL * LENGTH[d])));
  out[0] = Math.max(0, s) * 4;
  out[1] = Math.max(0, -s) * 4;
  out[2] = Math.max(0, Math.abs(s) - 0.5) * 4;
  out[3] = g.road[j];
  out[4] = g.trail[j];
  out[5] = g.stream[j];
  out[6] = g.rail[j];
  out[7] = g.water[j] > 0.5 ? 1 : 0;
  out[8] = g.wood[j];
  out[9] = g.rock[j];
  out[10] = g.wet[j];
  out[11] = g.built[j];
  out[12] = t.way[i] * t.way[j];
  out[13] = g.stream[i] * g.stream[j];
  out[14] = t.low[j] - t.low[i];
  out[15] = t.high[j] - t.high[i];
}

export function restFeatures(t: Terrain, i: number, out: Float64Array) {
  const g = t.grid.layers;
  out[0] = g.road[i];
  out[1] = g.trail[i];
  out[2] = g.stream[i];
  out[3] = t.slope[i];
  out[4] = t.low[i];
  out[5] = t.high[i];
  out[6] = t.near[i];
  out[7] = g.wood[i];
  out[8] = g.rock[i];
  out[9] = g.built[i];
  out[10] = g.stream[i] * t.way[i];
}

/** Everything about one walker type that does not change during a walk. */
export class Policy {
  readonly score = new Float32Array(M * 8); // exp of the move score, per cell and direction
  /** exp(-(resting score)) per cell; the step-dependent part is one factor per step. */
  readonly restOdds = new Float32Array(M);
  /** 1 / (sum of move weights) per cell and arrival heading. */
  readonly norm = new Float32Array(M * 8);
  readonly turn = new Float32Array(64); // exp of the turn score, [from * 8 + to]
  readonly restT: number;
  readonly share: number;

  constructor(t: Terrain, w: WalkWeights, k: number) {
    const f = new Float64Array(MOVE.length);
    const r = new Float64Array(REST.length);
    for (let i = 0; i < M; i++) {
      const y = (i / N) | 0;
      const x = i % N;
      for (let d = 0; d < 8; d++) {
        const j = ((y + DIRS[d][0] + N) % N) * N + ((x + DIRS[d][1] + N) % N);
        moveFeatures(t, i, j, d, f);
        let s = 0;
        for (let q = 0; q < f.length; q++) s += w.move[k][q] * f[q];
        this.score[i * 8 + d] = Math.exp(s);
      }
      restFeatures(t, i, r);
      let s = 0;
      for (let q = 0; q < r.length; q++) s += w.rest[k][q] * r[q];
      this.restOdds[i] = Math.exp(-(w.rest0[k] + s));
    }
    for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) this.turn[a * 8 + b] = Math.exp(w.turn[k][Math.min((a - b + 8) % 8, (b - a + 8) % 8)]);
    for (let i = 0; i < M; i++) for (let a = 0; a < 8; a++) {
      let z = 0;
      for (let d = 0; d < 8; d++) z += this.score[i * 8 + d] * this.turn[a * 8 + d];
      this.norm[i * 8 + a] = 1 / z;
    }
    this.restT = w.rest_t[k];
    const top = Math.max(...w.mix);
    this.share = Math.exp(w.mix[k] - top) / w.mix.reduce((s, m) => s + Math.exp(m - top), 0);
  }

  /** Factor on the resting odds at a step. Nobody rests in the first two steps. */
  hold(step: number, steps: number): number {
    return step < 2 ? Infinity : Math.exp(-this.restT * ((step / steps) * 4));
  }
}

/** The second model: which cells people tend to be found in, without walking. */
export function staticMap(t: Terrain, weights: number[]): Float32Array {
  const f = new Float64Array(REST.length);
  const out = new Float32Array(M);
  for (let i = 0; i < M; i++) {
    restFeatures(t, i, f);
    let s = 0;
    for (let q = 0; q < f.length; q++) s += weights[q] * f[q];
    out[i] = Math.exp(s);
  }
  return out;
}

export type WalkInput = {
  start: Float32Array;
  /** Places the person may have passed, as cell masks, in any order. */
  marks?: Uint8Array[];
  /** Largest number of 100 m steps the person can have taken so far. */
  maxSteps?: number;
};

/** Walks this unlikely are left where they are instead of being followed further. */
const NEGLIGIBLE = 1e-9;

/** One byte per cell: bit k is set where mark k covers the cell. */
export function markBits(marks: Uint8Array[]): Uint8Array {
  const bits = new Uint8Array(M);
  marks.forEach((m, k) => {
    for (let i = 0; i < M; i++) if (m[i]) bits[i] |= 1 << k;
  });
  return bits;
}

/**
 * Exact forward pass over (cell, heading). With marks, a separate state is kept for every combination of marks passed
 * so far. Result [c] is the probability of ending in each cell having passed exactly the marks in the bits of c.
 */
export function walk(policies: Policy[], steps: number, input: WalkInput): Float32Array[] {
  const marks = input.marks ?? [];
  const bits = markBits(marks);
  const combinations = 1 << marks.length;
  const limit = Math.min(steps, input.maxSteps ?? steps);
  const result = Array.from({ length: combinations }, () => new Float32Array(M));
  const inflow = new Float64Array(8);
  for (const pol of policies) {
    const { score, turn, norm, restOdds } = pol;
    let states = result.map(() => new Float32Array(M * 8));
    let next = result.map(() => new Float32Array(M * 8));
    const live = new Uint8Array(combinations);
    let r0 = N, r1 = -1, c0 = N, c1 = -1;
    for (let i = 0; i < M; i++) if (input.start[i] > 0) {
      for (let d = 0; d < 8; d++) states[bits[i]][i * 8 + d] = (input.start[i] * pol.share) / 8;
      live[bits[i]] = 1;
      const y = (i / N) | 0, x = i % N;
      r0 = Math.min(r0, y); r1 = Math.max(r1, y); c0 = Math.min(c0, x); c1 = Math.max(c1, x);
    }
    for (let t = 0; t < limit; t++) {
      for (const n of next) for (let y = Math.max(0, r0 - 1); y <= Math.min(N - 1, r1 + 1); y++) n.fill(0, (y * N + Math.max(0, c0 - 1)) * 8, (y * N + Math.min(N - 1, c1 + 1) + 1) * 8);
      const hold = pol.hold(t, steps);
      const before = Uint8Array.from(live);
      for (let s = 0; s < combinations; s++) {
        if (!before[s]) continue;
        const p = states[s];
        const own = next[s];
        const rested = result[s];
        for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) {
          const i = y * N + x, b = i * 8;
          const any = p[b] + p[b + 1] + p[b + 2] + p[b + 3] + p[b + 4] + p[b + 5] + p[b + 6] + p[b + 7];
          if (any < NEGLIGIBLE) {
            rested[i] += any;
            continue;
          }
          const stay = 1 / (1 + restOdds[i] * hold);
          rested[i] += any * stay;
          const go = 1 - stay;
          for (let from = 0; from < 8; from++) inflow[from] = p[b + from] * go * norm[b + from];
          const edge = y < 2 || x < 2 || y >= N - 2 || x >= N - 2;
          for (let d = 0; d < 8; d++) {
            if (edge) {
              const ny = y + DIRS[d][0], nx = x + DIRS[d][1];
              if (ny < 1 || nx < 1 || ny >= N - 1 || nx >= N - 1) continue;
            }
            const m = score[b + d] * (inflow[0] * turn[d] + inflow[1] * turn[8 + d] + inflow[2] * turn[16 + d] + inflow[3] * turn[24 + d]
              + inflow[4] * turn[32 + d] + inflow[5] * turn[40 + d] + inflow[6] * turn[48 + d] + inflow[7] * turn[56 + d]);
            const j = i + OFFSET[d];
            const c = s | bits[j];
            if (c === s) own[j * 8 + d] += m;
            else {
              next[c][j * 8 + d] += m;
              live[c] = 1;
            }
          }
        }
      }
      [states, next] = [next, states];
      r0 = Math.max(1, r0 - 1); c0 = Math.max(1, c0 - 1); r1 = Math.min(N - 2, r1 + 1); c1 = Math.min(N - 2, c1 + 1);
    }
    for (let s = 0; s < combinations; s++) if (live[s]) for (let i = 0; i < M; i++) for (let d = 0; d < 8; d++) result[s][i] += states[s][i * 8 + d];
  }
  return result;
}

/** Draws individual walks from the same policy for display. Returns cell coordinates, [walker][step] as row, col pairs. */
export function sampleWalks(policies: Policy[], steps: number, start: Float32Array, count: number, random: () => number): { path: Float32Array; stop: Uint16Array } {
  const path = new Float32Array(count * (steps + 1) * 2);
  const stop = new Uint16Array(count);
  const cum = new Float64Array(M);
  let total = 0;
  for (let i = 0; i < M; i++) cum[i] = total += start[i];
  const w = new Float64Array(8);
  for (let n = 0; n < count; n++) {
    let u = random();
    let k = 0;
    while (k < policies.length - 1 && u > policies[k].share) u -= policies[k++].share;
    const pol = policies[k];
    const target = random() * total;
    let lo = 0, hi = M - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    let from = Math.floor(random() * 8);
    const jr = random() - 0.5, jc = random() - 0.5;
    const base = n * (steps + 1) * 2;
    let t = 0;
    for (; t <= steps; t++) {
      path[base + t * 2] = ((i / N) | 0) + jr;
      path[base + t * 2 + 1] = (i % N) + jc;
      if (t === steps || random() < 1 / (1 + pol.restOdds[i] * pol.hold(t, steps))) break;
      for (let d = 0; d < 8; d++) w[d] = pol.score[i * 8 + d] * pol.turn[from * 8 + d];
      let v = random() / pol.norm[i * 8 + from];
      let d = 0;
      while (d < 7 && (v -= w[d]) > 0) d++;
      const j = i + OFFSET[d];
      const y = (j / N) | 0, x = j % N;
      if (y < 1 || x < 1 || y >= N - 1 || x >= N - 1) break;
      i = j;
      from = d;
    }
    t = Math.min(t, steps);
    stop[n] = t;
    for (let s = t + 1; s <= steps; s++) {
      path[base + s * 2] = path[base + t * 2];
      path[base + s * 2 + 1] = path[base + t * 2 + 1];
    }
  }
  return { path, stop };
}
