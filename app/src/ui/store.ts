/** Application state and the actions that change it. */
import { computed, signal } from "@preact/signals";
import { Engine } from "../engine/client";
import { CELL, type LngLat, N, toCell, toLngLat } from "../engine/grid";
import { type Assignment, type Category, sweepRoute } from "../engine/search";
import type { AreaInfo, Clue, Result, Search, Why } from "../engine/worker";
import type { loadReader, Reading } from "../engine/reader";
import { SearchMap } from "./map";

export type Report = { text: string; category: Category; age: number | null; lastSeen: Date | null; place: string; condition: string; clothing: string };
export type Entry = {
  id: string;
  text: string;
  effect: "searched" | "clue" | "found" | "note";
  placeName: string;
  cells: number[];
  /** Detection chance for a search, or trust for a clue. */
  weight: number;
};
export type Draft = Omit<Entry, "id"> & { reading: Reading | null; needsPlace: boolean };
export type Example = { label: string; text: string; at: LngLat; category: Category };

export const report = signal<Report>({ text: "", category: "unknown", age: null, lastSeen: null, place: "", condition: "", clothing: "" });
export const reading = signal<Reading | null>(null);
export const point = signal<LngLat | null>(null);
export const phase = signal<"report" | "loading" | "search" | "practice">("report");
export const practising = signal(false);
export const progress = signal({ share: 0, bytes: 0 });
export const area = signal<AreaInfo | null>(null);
export const result = signal<Result | null>(null);
export const view = signal<"homeward" | "rings">("homeward");
export const useTime = signal(false);
export const teams = signal({ count: 3, people: 4, hours: 3, night: false });
export const plan = signal<Assignment[]>([]);
export const chosen = signal<number | null>(null);
export const why = signal<Why | null>(null);
export const log = signal<Entry[]>([]);
export const draft = signal<Draft | null>(null);
export const picking = signal<"point" | "draft" | null>(null);
export const busy = signal(false);
export const engineReady = signal(false);
export const error = signal<string | null>(null);
export const readerState = signal<"idle" | "loading" | "ready" | "failed">("idle");
export const clock = signal({ step: 0, playing: false });
/** True once every app file is stored on the device. */
export const savedApp = signal(false);
export const savedArea = signal(false);
export const online = signal(navigator.onLine);

addEventListener("online", () => (online.value = true));
addEventListener("offline", () => (online.value = false));

export const hoursMissing = computed(() => {
  const seen = report.value.lastSeen;
  return seen ? Math.max(0, (Date.now() - seen.getTime()) / 3600000) : null;
});
export const teamPos = computed(() => plan.value.reduce((sum, a) => sum + a.pos, 0));

const engine = new Engine();
engine.onProgress = (share, bytes) => (progress.value = { share, bytes: progress.value.bytes + bytes });
export let map: SearchMap;
/** Settles once the reader is loaded or has failed. */
let loadingReader: Promise<void> | null = null;
let reader: Awaited<ReturnType<typeof loadReader>> | null = null;

function fail(e: unknown) {
  error.value = e instanceof Error ? e.message : String(e);
}

export async function start(container: HTMLElement) {
  map = new SearchMap(container);
  map.onTap = tapped;
  const [weights] = await Promise.all([fetch("./models/walk.json").then((r) => r.json()), map.ready]);
  await engine.ask({ type: "init", weights: weights.walk, still: weights.static, blend: weights.blend });
  engineReady.value = true;
  requestAnimationFrame(tick);
  await prepareReader();
}

export function prepareReader(): Promise<void> {
  if (!reader && readerState.value !== "loading") loadingReader = openReader();
  return loadingReader ?? Promise.resolve();
}

async function openReader() {
  readerState.value = "loading";
  try {
    const m = await import("../engine/reader");
    reader = await m.loadReader(new URL("./models/", document.baseURI).href);
    readerState.value = "ready";
  } catch (e) {
    console.error(e);
    readerState.value = "failed";
  }
}

export async function readReport(text: string) {
  await prepareReader();
  if (!reader) return;
  busy.value = true;
  try {
    const r = await reader.read(text);
    const join = (label: string) => r.spans.filter((s) => s.label === label).map((s) => s.text).join(", ");
    reading.value = r;
    report.value = { text, category: r.category, age: r.age, lastSeen: r.lastSeen, place: r.spans.find((s) => s.label === "PLACE")?.text ?? "", condition: join("CONDITION"), clothing: join("ITEM") };
  } catch (e) {
    fail(e);
  } finally {
    busy.value = false;
  }
}

export function setPoint(p: LngLat) {
  point.value = p;
  map.setOrigin(p);
}

/** Looks up one place name. Only the name typed in the field is sent. */
export async function findPlace(name: string) {
  busy.value = true;
  error.value = null;
  try {
    const coords = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(name);
    let p: LngLat;
    if (coords && Math.abs(+coords[1]) <= 85 && Math.abs(+coords[2]) <= 180) p = { lat: +coords[1], lng: +coords[2] };
    else {
      const url = new URL("https://nominatim.openstreetmap.org/search");
      url.search = new URLSearchParams({ q: name, format: "jsonv2", limit: "1" }).toString();
      const hits = await (await fetch(url)).json();
      if (!hits.length) throw new Error(`No place called "${name}" was found. Try a nearby town, or tap the map.`);
      p = { lat: +hits[0].lat, lng: +hits[0].lon };
    }
    setPoint(p);
    map.flyTo(p, 13.2, 45);
    picking.value = "point";
  } catch (e) {
    fail(online.value ? e : new Error("You are offline. Type coordinates or tap the map instead."));
  } finally {
    busy.value = false;
  }
}

export function tapped(p: LngLat) {
  if (picking.value === "draft" && draft.value) {
    const c = toCell(point.value!, p);
    if (!c) return fail(new Error("That point is outside the 25 km search map."));
    const cells: number[] = [];
    const r = draft.value.effect === "searched" ? 3 : 0;
    for (let y = Math.max(0, c.row - r); y <= Math.min(N - 1, c.row + r); y++) for (let x = Math.max(0, c.col - r); x <= Math.min(N - 1, c.col + r); x++) if (Math.hypot(y - c.row, x - c.col) <= r + 0.3) cells.push(y * N + x);
    draft.value = { ...draft.value, cells, placeName: "Point on the map", needsPlace: false };
    picking.value = null;
    map.pin("draft", p, "pin pin-clue", "Here");
    return;
  }
  if (phase.value === "report") return setPoint(p);
  if (phase.value !== "search" || !result.value) return;
  const c = toCell(point.value!, p);
  const hit = c && result.value.segments.find((s) => s.cells.includes(c.index));
  if (hit) void choose(hit.id);
}

export async function begin() {
  if (!point.value) return;
  error.value = null;
  phase.value = "loading";
  picking.value = null;
  progress.value = { share: 0, bytes: 0 };
  log.value = [];
  try {
    map.flyTo(point.value);
    savedArea.value = false;
    const info = await engine.ask({ type: "load", origin: point.value });
    area.value = info;
    useTime.value = report.value.lastSeen !== null;
    await refresh();
    phase.value = practising.value ? "practice" : "search";
    void engine.ask({ type: "save" }).then((ok) => (savedArea.value = ok), () => {});
    clock.value = { step: 0, playing: !matchMedia("(prefers-reduced-motion: reduce)").matches };
    if (!clock.value.playing) clock.value = { step: result.value!.walkers.steps, playing: false };
  } catch (e) {
    fail(e);
    phase.value = practising.value ? "practice" : "report";
  }
}

export async function refresh() {
  busy.value = true;
  try {
    const clues: Clue[] = log.value.filter((e) => e.effect === "clue").map((e) => ({ id: e.id, cells: e.cells, trust: e.weight }));
    const searches: Search[] = log.value.filter((e) => e.effect === "searched").map((e) => ({ id: e.id, cells: e.cells, pod: e.weight }));
    const r = await engine.ask({ type: "query", query: { category: report.value.category, hours: useTime.value ? hoursMissing.value : null, clues, searches } });
    result.value = r;
    map.walkers.load(r.walkers, point.value!, SearchMap.heights(area.value!.dem));
    clock.value = { ...clock.value, step: clock.value.playing ? 0 : r.walkers.steps };
    chosen.value = null;
    why.value = null;
    map.focus(null);
    if (!practising.value) show();
    if (!practising.value) await replan();
  } finally {
    busy.value = false;
  }
}

export function show() {
  const r = result.value;
  if (!r) return;
  map.showProbability(view.value === "rings" ? r.rings : r.homeward);
  map.showRings(view.value === "rings" ? r.quantiles : null);
  map.showSearched(log.value.filter((e) => e.effect === "searched").flatMap((e) => e.cells));
}

export async function replan() {
  if (!result.value) return;
  const { count, people, hours, night } = teams.value;
  const mid = (N / 2) * N + N / 2;
  plan.value = await engine.ask({ type: "assign", start: mid, teams: count, conditions: { people, hours, night } });
  map.showTeams(plan.value, plan.value.map((a) => sweepRoute(a.segment, point.value!)));
}

export async function choose(id: number) {
  chosen.value = id;
  why.value = null;
  map.focus(result.value!.segments[id]);
  why.value = await engine.ask({ type: "why", segment: id });
}

/** How thorough a search sounds, as a detection chance the user can still change. */
function thoroughness(r: Reading): number {
  const words = r.spans.filter((s) => s.label === "COVERAGE").map((s) => s.text.toLowerCase()).join(" ");
  if (/quick|brief|hasty|partial|half|once over|drive|rápid|parcial|대충|빠르게|일부|ざっと|一部/.test(words)) return 0.4;
  if (/twice|thorough|full|grid|every|careful|dog|dos veces|completo|a fondo|두 번|꼼꼼|전부|샅샅이|二回|くまなく|徹底/.test(words)) return 0.9;
  return 0.7;
}

export async function readMessage(text: string) {
  if (!reader) return;
  busy.value = true;
  error.value = null;
  try {
    const r = await reader.read(text);
    const effect = r.intent === "searched" ? "searched" : r.intent === "clue" || r.intent === "sighting" ? "clue" : r.intent === "found" ? "found" : "note";
    let cells: number[] = [];
    let placeName = "";
    if (effect === "searched" || effect === "clue") for (const span of r.spans.filter((s) => s.label === "PLACE")) {
      const hit = await engine.ask({ type: "resolve", name: span.text });
      if (!hit) continue;
      placeName = hit.name;
      cells = effect === "searched" ? widen(hit.cells) : hit.cells;
      break;
    }
    const wanted = effect === "searched" || effect === "clue";
    draft.value = { text, reading: r, effect, placeName, cells, weight: effect === "searched" ? thoroughness(r) : r.intent === "sighting" ? 0.7 : 0.8, needsPlace: wanted && !cells.length };
    if (wanted && !cells.length) picking.value = "draft";
  } catch (e) {
    fail(e);
  } finally {
    busy.value = false;
  }
}

/** The part of a feature a team plausibly covered: within 3 km of its closest point, 100 m either side. */
function widen(cells: number[]): number[] {
  const close = nearest(cells);
  const out = new Set<number>();
  for (const i of cells) {
    if (Math.hypot(((i / N) | 0) - ((close / N) | 0), (i % N) - (close % N)) * CELL > 3000) continue;
    for (const d of [0, 1, -1, N, -N]) if (i + d >= 0 && i + d < N * N) out.add(i + d);
  }
  return [...out];
}

function nearest(cells: number[]): number {
  let best = cells[0];
  let top = Infinity;
  for (const i of cells) {
    const d = Math.hypot(((i / N) | 0) - N / 2, (i % N) - N / 2);
    if (d < top) {
      top = d;
      best = i;
    }
  }
  return best;
}

export async function applyDraft() {
  const d = draft.value;
  if (!d) return;
  const entry: Entry = { id: crypto.randomUUID(), text: d.text, effect: d.effect, placeName: d.placeName, cells: d.cells, weight: d.weight };
  log.value = [...log.value, entry];
  cancelDraft();
  const spot = entry.effect === "clue" ? nearest(entry.cells) : 0;
  if (entry.effect === "clue") map.pin(`log-${entry.id}`, toLngLat(point.value!, (spot / N) | 0, spot % N), "pin pin-clue", "Clue");
  if (entry.effect === "clue" || entry.effect === "searched") await refresh().catch(fail);
}

export function cancelDraft() {
  draft.value = null;
  picking.value = null;
  map.unpin("draft");
}

export async function undo(id: string) {
  log.value = log.value.filter((e) => e.id !== id);
  map.unpin(`log-${id}`);
  await refresh().catch(fail);
}

export function restart() {
  practising.value = false;
  phase.value = "report";
  for (const s of [result, area, why, chosen, draft, picking, error]) s.value = null;
  plan.value = [];
  log.value = [];
  map.showProbability(null);
  map.showRings(null);
  map.showSearched([]);
  map.showTeams([], []);
  map.focus(null);
  map.walkers.clear();
  map.unpin("log-");
}

export function practiceQuery(origin: LngLat) {
  setPoint(origin);
  report.value = { text: "", category: "hiker", age: null, lastSeen: null, place: "", condition: "", clothing: "" };
  return begin();
}
export const replay = (find: LngLat) => engine.ask({ type: "replay", find });

let before = 0;
function tick(now: number) {
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  const r = result.value;
  if (r) {
    const steps = r.walkers.steps;
    if (clock.value.playing) {
      const step = clock.value.step + (dt * steps) / 14;
      clock.value = step >= steps ? { step: steps, playing: false } : { step, playing: true };
    }
    const visible = view.value === "homeward" && (phase.value === "search" || phase.value === "practice");
    const w = map.walkers;
    const opacity = !visible ? 0 : clock.value.playing || clock.value.step < steps ? 0.55 : Math.max(0.12, w.opacity - dt * 0.4);
    if (opacity !== w.opacity || w.step !== clock.value.step) {
      w.opacity = opacity;
      w.step = clock.value.step;
      map.map.triggerRepaint();
    }
  }
  requestAnimationFrame(tick);
}
