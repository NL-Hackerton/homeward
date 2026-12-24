import { expect, test } from "bun:test";
import { AREAS, type Grid, type Layer, LINES, N, tilesFor, toCell, toLngLat } from "../src/engine/grid";
import { applySearches, areaBefore, assign, detection, distanceQuantiles, onRings, radial, segments, sweepRoute, travelTimes } from "../src/engine/search";

const M = N * N;
const MID = (N / 2) * N + N / 2;
const flat = (origin = { lat: 44, lng: -74 }): Grid => ({
  origin, dem: new Float32Array(M), places: [], missingTiles: 0,
  layers: Object.fromEntries([...LINES, ...AREAS].map((k) => [k, new Float32Array(M)])) as Record<Layer, Float32Array>,
});
const sum = (p: ArrayLike<number>) => Array.from(p).reduce((a, b) => a + b, 0);
const rings = onRings(null, radial([0.7, 1.9, 3.6, 11.3]));
const day = { night: false, hours: 3, people: 4 };

test("cells and coordinates round-trip at high latitude and next to the date line", () => {
  for (const origin of [{ lat: 0, lng: 0 }, { lat: 69.6, lng: 18.9 }, { lat: -16.8, lng: 179.7 }]) {
    for (const [r, c] of [[0, 0], [128, 128], [255, 255], [17, 201]]) expect(toCell(origin, toLngLat(origin, r, c))).toEqual({ row: r, col: c, index: r * N + c });
    expect(tilesFor(origin, 14).length).toBeGreaterThan(80);
  }
  expect(toCell({ lat: 0, lng: 0 }, { lat: 1, lng: 1 })).toBeNull();
});

test("a map across the date line asks for real tiles and accepts points from both sides", () => {
  const origin = { lat: -16.82, lng: 179.97 };
  const tiles = tilesFor(origin, 14);
  expect(tiles.every((t) => t.column >= 0 && t.column < 2 ** 14)).toBe(true);
  expect(tiles.some((t) => t.column === 0) && tiles.some((t) => t.column === 2 ** 14 - 1)).toBe(true);
  expect(toCell(origin, { lat: -16.82, lng: -179.97 })!.col).toBeGreaterThan(128);
});

test("a failed search moves belief elsewhere by Bayes' rule", () => {
  const cells = [MID, MID + 1, MID + 2];
  const before = sum(cells.map((i) => rings[i]));
  const { map, cleared } = applySearches(rings, [{ cells, pod: 0.7 }]);
  expect(cleared).toBeCloseTo(before * 0.7, 4);
  expect(sum(cells.map((i) => map[i]))).toBeCloseTo((before * 0.3) / (1 - before * 0.7), 4);
  expect(sum(map)).toBeCloseTo(1, 3);
});

test("searching everything perfectly leaves a usable map", () => {
  const { map } = applySearches(rings, [{ cells: Array.from({ length: M }, (_, i) => i), pod: 1 }]);
  expect(map.every(Number.isFinite)).toBe(true);
  expect(sum(map)).toBeCloseTo(1, 3);
});

test("segments never overlap, never include water and teams never share one", () => {
  const grid = flat();
  for (let i = MID + 10; i < MID + 60; i++) grid.layers.water[i] = 1;
  const segs = segments(rings, grid);
  const all = segs.flatMap((s) => Array.from(s.cells));
  expect(new Set(all).size).toBe(all.length);
  expect(all.some((i) => grid.layers.water[i] > 0.5)).toBe(false);
  const plan = assign(segs, travelTimes(grid, MID), 5, day);
  expect(plan).toHaveLength(5);
  expect(new Set(plan.map((a) => a.segment.id)).size).toBe(5);
  for (let i = 1; i < plan.length; i++) expect(plan[i].pos).toBeLessThanOrEqual(plan[i - 1].pos);
});

test("no team, no time and unreachable ground give no assignment", () => {
  const grid = flat();
  const segs = segments(rings, grid);
  const time = travelTimes(grid, MID);
  expect(assign(segs, time, 0, day)).toEqual([]);
  expect(assign(segs, time, 3, { ...day, hours: 0.2 })).toEqual([]);
  const island = flat();
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (Math.abs(r - 128) === 3 || Math.abs(c - 128) === 3) island.layers.water[r * N + c] = 1;
  const far = segs.filter((s) => Math.hypot(s.row - 128, s.col - 128) > 12);
  expect(assign(far, travelTimes(island, MID), 3, day)).toEqual([]);
});

test("every dry cell on open ground can be reached", () => {
  expect(travelTimes(flat(), MID).every(Number.isFinite)).toBe(true);
});

test("teams can cross water on a bridge", () => {
  const grid = flat();
  for (let r = 0; r < N; r++) for (let c = 140; c < 145; c++) grid.layers.water[r * N + c] = 1;
  expect(travelTimes(grid, MID)[MID + 40]).toBe(Infinity);
  for (let c = 100; c < 200; c++) grid.layers.road[(N / 2) * N + c] = 1;
  expect(travelTimes(grid, MID)[MID + 40]).toBeLessThan(2);
});

test("detection falls at night and rises with effort", () => {
  const [s] = segments(rings, flat());
  expect(detection(s, 3, 4, true)).toBeLessThan(detection(s, 3, 4, false));
  expect(detection(s, 6, 4, false)).toBeGreaterThan(detection(s, 3, 4, false));
  expect(detection(s, 0, 4, false)).toBe(0);
});

test("undocumented groups are marked as borrowed", () => {
  expect(distanceQuantiles("hunter", "flat")).toEqual({ km: [0.4, 1.1, 2.0, 6.1], borrowed: true });
  expect(distanceQuantiles("dementia", "urban").borrowed).toBe(false);
  expect(distanceQuantiles("autism", "flat").borrowed).toBe(true);
});

test("area before a find is zero at the peak and symmetrical ties are shared", () => {
  const even = new Float32Array(M).fill(1 / M);
  expect(areaBefore(even, 5)).toBeCloseTo((M - 1) / 200, 3);
  const peak = Float32Array.from(even);
  peak[9] = 1;
  expect(areaBefore(peak, 9)).toBe(0);
});

test("sweep routes stay on their segment", () => {
  const origin = { lat: 44, lng: -74 };
  const [s] = segments(rings, flat(origin));
  const route = sweepRoute(s, origin);
  expect(route.length).toBeGreaterThan(3);
  for (const p of route) expect(s.cells.includes(toCell(origin, p)!.index)).toBe(true);
});
