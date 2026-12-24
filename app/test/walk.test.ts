import { expect, test } from "bun:test";
import { gunzipSync } from "bun";
import { AREAS, type Grid, type Layer, LINES, N } from "../src/engine/grid";
import { believe, combine, onRings, radial } from "../src/engine/search";
import { Policy, prepare, staticMap, walk } from "../src/engine/walk";
import meta from "./fixtures/walk.json";
import model from "../public/models/walk.json";

const M = N * N;
const raw = gunzipSync(new Uint8Array(await Bun.file(new URL("./fixtures/walk.bin.gz", import.meta.url)).arrayBuffer()));
const height = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + M * 2));
const layers = Object.fromEntries(meta.layers.map((k, i) => [k, Float32Array.from(raw.subarray(M * 2 + i * M, M * 2 + (i + 1) * M), (v) => v / 16)])) as Record<Layer, Float32Array>;
const at = raw.byteOffset + M * 2 + meta.layers.length * M;
const expected = new Float32Array(raw.buffer.slice(at, at + M * 4));
const grid: Grid = { origin: { lat: meta.origin[0], lng: meta.origin[1] }, dem: Float32Array.from(height, (v) => v / 4), layers, places: [], missingTiles: 0 };
const terrain = prepare(grid);
const policies = meta.weights.mix.map((_, k) => new Policy(terrain, meta.weights, k));
const start = new Float32Array(M);
for (const r of [127, 128]) for (const c of [127, 128]) start[r * N + c] = 0.25;
const total = (p: Float32Array) => p.reduce((a, b) => a + b, 0);
const plus = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]);
const all4 = (ends: Float32Array[]) => ends.reduce(plus);
const square = (row: number, col: number) => {
  const mask = new Uint8Array(M);
  for (let r = row - 1; r <= row + 1; r++) for (let c = col - 1; c <= col + 1; c++) mask[r * N + c] = 1;
  return mask;
};

test("the browser walk matches the training code", () => {
  expect([...LINES, ...AREAS] as string[]).toEqual(meta.layers);
  const [got] = walk(policies, meta.weights.steps, { start });
  let apart = 0;
  for (let i = 0; i < M; i++) apart += Math.abs(got[i] - expected[i]);
  expect(apart / 2).toBeLessThan(1e-3); // total variation distance
});

test("splitting walks by the places they passed loses nothing, in any order", () => {
  const [all] = walk(policies, 60, { start });
  const a = square(120, 128);
  const b = square(114, 128);
  const ab = walk(policies, 60, { start, marks: [a, b] });
  const ba = walk(policies, 60, { start, marks: [b, a] });
  expect(ab).toHaveLength(4);
  expect(ab.every((p) => total(p) > 0)).toBe(true);
  expect(ab.reduce((s, p) => s + total(p), 0)).toBeCloseTo(total(all), 4);
  for (const [i, j] of [[0, 0], [1, 2], [2, 1], [3, 3]]) expect(total(ab[i])).toBeCloseTo(total(ba[j]), 6);
  expect(total(walk(policies, 60, { start, marks: [square(127, 127)] })[1])).toBeCloseTo(total(all), 4);
});

test("clues that may be wrong", () => {
  const marks = [square(100, 128), square(128, 160)];
  const ends = walk(policies, 60, { start, marks });
  const base = all4(ends);
  const near = (p: Float32Array, k: number) => p.reduce((s, v, i) => s + (Math.hypot(((i / N) | 0) - [100, 128][k], (i % N) - [128, 160][k]) < 12 ? v : 0), 0);
  const one = believe(base, [plus(ends[0], ends[2]), plus(ends[1], ends[3])], [0.95]);
  const strong = believe(base, ends, [0.95, 0.1]);
  expect(near(one.map, 0)).toBeGreaterThan(near(base, 0) * 3);
  expect(near(strong.map, 0)).toBeGreaterThan(near(one.map, 0) * 0.8); // a weak second clue does not cancel a strong first one
  expect(total(strong.map)).toBeCloseTo(1, 3);
  const nothing = believe(base, ends, [0, 0]);
  expect(nothing.map.every((v, i) => Math.abs(v - base[i]) < 1e-6)).toBe(true);
  const far = believe(base, walk(policies, 60, { start, marks: [square(5, 5)] }), [0.9]);
  expect(far.allFit).toBe(false);
  expect(total(far.map)).toBeCloseTo(1, 3);
});

test("a time limit keeps every walk within reach", () => {
  const [p] = walk(policies, 60, { start, maxSteps: 10 });
  expect(p.every((v, i) => v === 0 || Math.max(Math.abs(((i / N) | 0) - 127.5), Math.abs((i % N) - 127.5)) < 11)).toBe(true);
});

test("the published distance distribution survives the terrain model", () => {
  const w = radial([0.7, 1.9, 3.6, 11.3]);
  const within = (p: Float32Array, km: number) => p.reduce((s, v, i) => s + (Math.hypot(((i / N) | 0) - 127.5, (i % N) - 127.5) * 0.1 <= km ? v : 0), 0);
  const tilted = Float32Array.from({ length: M }, (_, i) => Math.exp(((i % N) - 128) / 40));
  for (const km of [1, 2, 4, 8]) for (const p of [onRings(expected, w), combine(expected, tilted, w)]) expect(within(p, km)).toBeCloseTo(within(onRings(null, w), km), 1);
});

test("the released model gives the same final map as the evaluated one", async () => {
  const data = gunzipSync(new Uint8Array(await Bun.file(new URL("./fixtures/final.bin.gz", import.meta.url)).arrayBuffer()));
  const at = data.byteOffset + M * 2 + meta.layers.length * M;
  const reference = new Float32Array(data.buffer.slice(at, at + M * 4)); // same grid as the first fixture
  const w = radial([0.7, 1.9, 3.6, 11.3]);
  const released = model.walk.mix.map((_, k) => new Policy(terrain, model.walk, k));
  const [walked] = walk(released, model.walk.steps, { start });
  const got = combine(walked, staticMap(terrain, model.static), w);
  expect(got.reduce((s, v, i) => s + Math.abs(v - reference[i]), 0) / 2).toBeLessThan(2e-3);
});
