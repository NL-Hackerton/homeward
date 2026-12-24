/** Application state and the actions that change it. */
import { computed, effect, signal } from "@preact/signals";
import { Engine } from "../engine/client";
import { CELL, type LngLat, N, toCell, toLngLat, wrapLng } from "../engine/grid";
import { type Assignment, type Category, type Setting, sweepRoute } from "../engine/search";
import { findCoordinates, looksNumeric } from "../engine/coordinates";
import { coversPart, shorterNames } from "../engine/partial";
import { lastSeen } from "../engine/times";
import { fromScene, HERE, toScene, zoneAt } from "../engine/zone";
import { isDark } from "../engine/sun";
import type { AreaInfo, Clue, Result, Search, Why } from "../engine/worker";
import type { loadReader, Reading } from "../engine/reader";
import { SearchMap } from "./map";

export type Report = { text: string; category: Category; age: number | null; lastSeen: Date | null; place: string; condition: string; clothing: string; heading: string };
export type Entry = {
  id: string;
  text: string;
  effect: "searched" | "clue" | "found" | "note";
  placeName: string;
  cells: number[];
  /** Detection chance for a search, or trust for a clue. */
  weight: number;
  at: Date;
};
/** `source` is the map feature or tapped point the message is about, before it is shaped for its meaning. */
export type Draft = Omit<Entry, "id" | "at"> & { reading: Reading; source: number[]; tapped: boolean };
export type Example = { label: string; text: string; at: LngLat; category: Category; setting?: Setting };

const BLANK: Report = { text: "", category: "unknown", age: null, lastSeen: null, place: "", condition: "", clothing: "", heading: "" };
export const report = signal<Report>(BLANK);
export const reading = signal<Reading | null>(null);
export const point = signal<LngLat | null>(null);
/** What a place search says is at the point. */
export const pointName = signal("");
export const phase = signal<"report" | "loading" | "search" | "practice">("report");
export const practising = signal(false);
export const progress = signal({ share: 0, bytes: 0 });
export const area = signal<AreaInfo | null>(null);
export const result = signal<Result | null>(null);
export const view = signal<"homeward" | "rings">("homeward");
export const useTime = signal(false);
export const setting = signal<Setting>("mountain");
const TEAMS = { count: 3, people: 4, hours: 3, night: false };
export const teams = signal(TEAMS);
/** Whether it is dark at the last seen point now; sets where the light switch starts. */
export const dark = signal(false);
export const plan = signal<Assignment[]>([]);
export const chosen = signal<number | null>(null);
export const why = signal<Why | null>(null);
export const log = signal<Entry[]>([]);
export const draft = signal<Draft | null>(null);
export const picking = signal<"point" | "draft" | null>(null);
export const busy = signal(false);
export const engineReady = signal(false);
export const error = signal<string | null>(null);
/** Time zone of the last seen point. */
export const zone = signal(HERE);
/** Short word on what the last change did. */
export const notice = signal<string | null>(null);
export const readerState = signal<"idle" | "loading" | "ready" | "failed">("idle");
export const clock = signal({ step: 0, playing: false });
/** True once every app file is stored on the device. */
export const savedApp = signal(false);
export const savedArea = signal(false);
export const online = signal(navigator.onLine);

addEventListener("online", () => (online.value = true));
addEventListener("offline", () => (online.value = false));

/** The moment the current map is computed for. */
const now = signal(Date.now());
export const hoursMissing = computed(() => {
  const seen = report.value.lastSeen;
  return seen ? Math.max(0, (now.value - seen.getTime()) / 3600000) : null;
});
/** Reachable ground grows with time, so a map with a time limit is renewed while it is open. */
const RENEW = 10 * 60000;
setInterval(() => {
  if (phase.value === "search" && useTime.value && !draft.value && !busy.value && Date.now() - now.value > RENEW) void refresh().catch(fail);
}, 30000);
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

/** Grows when a search starts or ends, so that late answers for an earlier one are dropped. */
let session = 0;

export async function readReport(text: string) {
  const mine = session;
  busy.value = true;
  try {
    await prepareReader();
    if (!reader) return;
    const r = await reader.read(text, toScene(new Date(), zone.value));
    if (mine !== session) return;
    const join = (label: string) => r.spans.filter((s) => s.label === label).map((s) => s.text).join(", ");
    reading.value = r;
    const at = findCoordinates(text);
    if (at) {
      setPoint(at);
      map.flyTo(at, 13.2, 45);
    }
    readSeen = r.lastSeen && fromScene(r.lastSeen, zone.value);
    report.value = { text, category: r.category, age: r.age, lastSeen: readSeen, place: r.spans.find((s) => s.label === "PLACE")?.text ?? "", condition: join("CONDITION"), clothing: join("ITEM"), heading: join("HEADING") };
  } catch (e) {
    fail(e);
  } finally {
    busy.value = false;
  }
}

/** Last seen time as read from the report, to tell it from one that was typed. */
let readSeen: Date | null = null;

/** The clock time in the report stays the same when the zone changes; "40 minutes ago" stays the same moment. */
export function setZone(next: string) {
  const seen = report.value.lastSeen;
  const shown = seen && toScene(seen, zone.value);
  zone.value = next;
  if (!seen || !shown) return;
  const again = seen === readSeen && reading.value ? lastSeen(reading.value.spans.filter((s) => s.label === "LAST_SEEN").map((s) => s.text), toScene(new Date(), next)) : null;
  const moved = fromScene(again ?? shown, next);
  if (again) readSeen = moved;
  report.value = { ...report.value, lastSeen: moved };
}

/** An example can carry the setting its report describes. Elsewhere it is read from the map. */
let given: Setting | undefined;

export function setPoint(p: LngLat, name = "", as?: Setting) {
  given = as;
  setZone(zoneAt(p));
  point.value = p;
  pointName.value = name;
  map.setOrigin(p);
}

/** Looks up one place name. Only the name typed in the field is sent. */
export async function findPlace(name: string) {
  busy.value = true;
  error.value = null;
  try {
    let p = findCoordinates(name);
    let label = "";
    if (!p) {
      if (looksNumeric(name)) throw new Error("These coordinates could not be read. Use degrees, for example 45.3736, -121.6960 or 45.3736 N, 121.6960 W, or tap the map.");
      if (!online.value) throw new Error("Place search needs a connection. Type coordinates or tap the map.");
      const search = async (q: string) => {
        const url = new URL("https://nominatim.openstreetmap.org/search");
        url.search = new URLSearchParams({ q, format: "jsonv2", limit: "1" }).toString();
        return fetch(url).then((res) => (res.ok ? res.json() : Promise.reject(new Error()))).catch(() => {
          throw new Error("Place search is not responding. Type coordinates or tap the map.");
        });
      };
      let hits = await search(name);
      for (const shorter of shorterNames(name)) {
        if (hits.length) break;
        await new Promise((ok) => setTimeout(ok, 1100)); // the free search allows one request a second
        hits = await search(shorter);
      }
      if (!hits.length) throw new Error(`No place called "${name}" was found. Try a nearby town, or tap the map.`);
      p = { lat: +hits[0].lat, lng: +hits[0].lon };
      label = String(hits[0].display_name);
    }
    setPoint(p, label);
    map.flyTo(p, 13.2, 45);
    picking.value = "point";
  } catch (e) {
    // an earlier point must not pass for the place that was just asked for
    point.value = null;
    pointName.value = "";
    map.pin("origin", null, "", "");
    fail(e);
  } finally {
    busy.value = false;
  }
}

/** Cells a message is about: searched ground is widened to what a team covers, a clue keeps the feature or the tapped spot. */
function shape(effect: Entry["effect"], source: number[], tapped: boolean): number[] {
  if (!source.length || effect === "note" || effect === "found") return [];
  if (effect === "clue") return source;
  if (!tapped) return widen(source);
  const row = (source[0] / N) | 0, col = source[0] % N;
  const cells: number[] = [];
  for (let y = Math.max(0, row - 3); y <= Math.min(N - 1, row + 3); y++) for (let x = Math.max(0, col - 3); x <= Math.min(N - 1, col + 3); x++) if (Math.hypot(y - row, x - col) <= 3.3) cells.push(y * N + x);
  return cells;
}

const usual = (effect: Entry["effect"], r: Reading, text: string) => (effect === "searched" ? thoroughness(r) * (coversPart(text) ? 0.5 : 1) : r.intent === "sighting" ? 0.7 : 0.8);
export const placeMissing = computed(() => draft.value !== null && (draft.value.effect === "searched" || draft.value.effect === "clue") && !draft.value.cells.length);

export function setMeaning(effect: Entry["effect"]) {
  const d = draft.value!;
  draft.value = { ...d, effect, cells: shape(effect, d.source, d.tapped), weight: usual(effect, d.reading, d.text) };
  map.showDraft(draft.value.cells);
  picking.value = placeMissing.value ? "draft" : null;
}

/** Puts the open message at a point on the map. */
export function placeDraft(p: LngLat) {
  const d = draft.value!;
  const c = toCell(point.value!, p);
  if (!c) return fail(new Error("That point is outside the 25 km search map."));
  draft.value = { ...d, source: [c.index], tapped: true, cells: shape(d.effect, [c.index], true), placeName: "Point on the map" };
  picking.value = null;
  map.showDraft(draft.value.cells);
  map.pin("draft", p, "pin pin-clue", "Here");
}

/** Puts the open message at coordinates or at a feature named on the loaded map. */
export async function findForDraft(name: string) {
  const at = findCoordinates(name);
  if (at) return placeDraft(at);
  const hit = await engine.ask({ type: "resolve", name });
  const d = draft.value;
  if (!d) return;
  if (!hit) return fail(new Error(`"${name}" is not named on this map. Type coordinates or mark the place on the map.`));
  error.value = null;
  draft.value = { ...d, source: hit.cells, tapped: false, cells: shape(d.effect, hit.cells, false), placeName: hit.name };
  map.showDraft(draft.value.cells);
  picking.value = null;
}

export const mapCentre = (): LngLat => {
  const c = map.map.getCenter();
  return { lat: c.lat, lng: wrapLng(c.lng) };
};

export function tapped(p: LngLat) {
  if (picking.value === "draft" && draft.value) return placeDraft(p);
  if (phase.value === "report") return setPoint({ lat: p.lat, lng: wrapLng(p.lng) });
  if (phase.value !== "search" || !result.value) return;
  const c = toCell(point.value!, p);
  const hit = c && result.value.segments.find((q) => q.cells.includes(c.index));
  if (hit) void choose(hit.id);
}

/** The point the current field log belongs to. */
let loaded: LngLat | null = null;

type Saved = { report: Report; point: LngLat; pointName: string; zone: string; setting: Setting; useTime: boolean; teams: typeof TEAMS; log: Entry[]; at: number };
const KEEP = "homeward-search";
const readSaved = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(KEEP) ?? "null", (key, v) => ((key === "lastSeen" || key === "at") && typeof v === "string" ? new Date(v) : v));
  } catch {
    return null;
  }
};
/** The last search on this device, offered again after the page was closed. */
export const savedSearch = signal(readSaved());

export function forgetSaved() {
  localStorage.removeItem(KEEP);
  savedSearch.value = null;
}

effect(() => {
  if (phase.value !== "search" || practising.value || !point.value || !result.value) return;
  const saved: Saved = { report: report.value, point: point.value, pointName: pointName.value, zone: zone.value, setting: setting.value, useTime: useTime.value, teams: teams.value, log: log.value, at: Date.now() };
  try {
    localStorage.setItem(KEEP, JSON.stringify(saved));
  } catch {
    /* storage is full or switched off: the search still works, it is only not kept */
  }
});

export async function continueSaved() {
  const saved = savedSearch.value;
  if (!saved) return;
  report.value = saved.report;
  setPoint(saved.point, saved.pointName);
  zone.value = saved.zone;
  report.value = saved.report;
  setting.value = saved.setting;
  useTime.value = saved.useTime;
  dark.value = isDark(saved.point, new Date());
  teams.value = { ...saved.teams, night: dark.value };
  log.value = saved.log;
  loaded = saved.point;
  await begin();
  for (const entry of saved.log) pinClue(entry);
}

const mayDiscard = (what: string) => !log.value.length || confirm(`${what} Download the handover first if you need them. Continue?`);

/** Back to the report with everything kept, to correct it or to move the point. */
export function editReport() {
  session++;
  busy.value = false;
  cancelDraft();
  phase.value = "report";
}

/** Loads the ground around the point and computes the map. A search that is only corrected keeps its field reports. */
export async function begin() {
  if (!point.value) return;
  // the field log belongs to the ground around one point
  const keep = loaded !== null && loaded.lat === point.value.lat && loaded.lng === point.value.lng;
  if (!keep && !mayDiscard("Moving the last seen point clears the field reports.")) return;
  if (!keep && !practising.value && savedSearch.value?.log.length && !confirm("This replaces the saved search and its field reports. Continue?")) return;
  if (!practising.value) savedSearch.value = null;
  const mine = ++session;
  error.value = null;
  phase.value = "loading";
  cancelDraft();
  progress.value = { share: 0, bytes: 0 };
  if (!keep) clearLog();
  try {
    map.flyTo(point.value);
    map.foldCredits();
    savedArea.value = false;
    const info = await engine.ask({ type: "load", origin: point.value });
    if (mine !== session) return;
    area.value = info;
    loaded = point.value;
    if (!keep) {
      setting.value = given ?? info.setting;
      dark.value = isDark(point.value, new Date());
      teams.value = { ...teams.value, night: dark.value };
      useTime.value = report.value.lastSeen !== null;
    }
    await refresh();
    if (mine !== session) return;
    phase.value = practising.value ? "practice" : "search";
    void engine.ask({ type: "save" }).then((ok) => { if (mine === session) savedArea.value = ok; }, () => {});
    clock.value = { step: 0, playing: !matchMedia("(prefers-reduced-motion: reduce)").matches };
    if (!clock.value.playing) clock.value = { step: result.value!.walkers.steps, playing: false };
  } catch (e) {
    if (mine !== session) return;
    fail(e);
    phase.value = practising.value ? "practice" : "report";
  }
}

export async function refresh() {
  const mine = session;
  busy.value = true;
  now.value = Date.now();
  try {
    const clues: Clue[] = log.value.filter((e) => e.effect === "clue").map((e) => ({ id: e.id, cells: e.cells, trust: e.weight }));
    const searches: Search[] = log.value.filter((e) => e.effect === "searched").map((e) => ({ id: e.id, cells: e.cells, pod: e.weight }));
    const r = await engine.ask({ type: "query", query: { category: report.value.category, setting: setting.value, hours: useTime.value ? hoursMissing.value : null, clues, searches } });
    if (mine !== session) return;
    result.value = r;
    map.walkers.load(r.walkers, point.value!, SearchMap.heights(area.value!.dem));
    clock.value = { ...clock.value, step: clock.value.playing ? 0 : r.walkers.steps };
    chosen.value = null;
    why.value = null;
    map.focus(null);
    if (!practising.value) {
      show();
      await replan();
    }
  } finally {
    if (mine === session) busy.value = false;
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

/** Reads one field message into a draft. Returns false when it could not be read. */
export async function readMessage(text: string): Promise<boolean> {
  if (!reader) return false;
  notice.value = null;
  const mine = session;
  busy.value = true;
  error.value = null;
  try {
    const r = await reader.read(text);
    const effect = r.intent === "searched" ? "searched" : r.intent === "clue" || r.intent === "sighting" ? "clue" : r.intent === "found" ? "found" : "note";
    let source: number[] = [];
    let placeName = "";
    for (const span of r.spans.filter((s) => s.label === "PLACE")) {
      const hit = await engine.ask({ type: "resolve", name: span.text });
      if (!hit) continue;
      placeName = hit.name;
      source = hit.cells;
      break;
    }
    if (mine !== session) return false;
    draft.value = { text, reading: r, effect, placeName, source, tapped: false, cells: shape(effect, source, false), weight: usual(effect, r, text) };
    map.showDraft(draft.value.cells);
    if (placeMissing.value) picking.value = "draft";
    return true;
  } catch (e) {
    fail(e);
    return false;
  } finally {
    if (mine === session) busy.value = false;
  }
}

/** The part of a feature a team plausibly covered: within 3 km of its closest point, 100 m either side. */
function widen(cells: number[]): number[] {
  const close = nearest(cells);
  const out = new Set<number>();
  for (const i of cells) {
    if (Math.hypot(((i / N) | 0) - ((close / N) | 0), (i % N) - (close % N)) * CELL > 3000) continue;
    const col = i % N;
    for (const d of [0, 1, -1, N, -N]) if (i + d >= 0 && i + d < N * N && Math.abs(((i + d) % N) - col) <= 1) out.add(i + d);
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

function pinClue(entry: Entry) {
  if (entry.effect !== "clue") return;
  const spot = nearest(entry.cells);
  map.pin(`log-${entry.id}`, toLngLat(point.value!, (spot / N) | 0, spot % N), "pin pin-clue", "Clue");
}

export async function applyDraft() {
  const d = draft.value;
  if (!d) return;
  const first = plan.value.map((a) => a.segment.id).join();
  const entry: Entry = { id: crypto.randomUUID(), text: d.text, effect: d.effect, placeName: d.cells.length ? d.placeName : "", cells: d.cells, weight: d.weight, at: new Date() };
  log.value = [...log.value, entry];
  cancelDraft();
  pinClue(entry);
  notice.value = entry.effect === "found" || entry.effect === "note" ? "Kept in the field reports." : null;
  if (entry.effect !== "clue" && entry.effect !== "searched") return;
  await refresh().catch(fail);
  notice.value = `Map updated.${plan.value.map((a) => a.segment.id).join() === first ? "" : " Team areas changed, so tell teams already out."}`;
  map.fitTeams(plan.value);
}

export function cancelDraft() {
  draft.value = null;
  picking.value = null;
  map.unpin("draft");
  map.showDraft([]);
}

export async function undo(id: string) {
  log.value = log.value.filter((e) => e.id !== id);
  map.unpin(`log-${id}`);
  await refresh().catch(fail);
}

function clearLog() {
  log.value = [];
  map.unpin("log-");
}

export function restart() {
  if (!practising.value && !mayDiscard("A new search clears the report and the field reports.")) return;
  if (!practising.value) forgetSaved();
  loaded = null;
  teams.value = TEAMS;
  zone.value = HERE;
  pointName.value = "";
  notice.value = null;
  session++;
  busy.value = false;
  practising.value = false;
  phase.value = "report";
  report.value = BLANK;
  for (const q of [reading, point, result, area, why, chosen, error]) q.value = null;
  plan.value = [];
  view.value = "homeward";
  clearLog();
  cancelDraft();
  map.showProbability(null);
  map.showRings(null);
  map.showSearched([]);
  map.showTeams([], []);
  map.focus(null);
  map.walkers.clear();
  map.pin("origin", null, "", "");
}

export function practiceQuery(origin: LngLat) {
  setPoint(origin);
  report.value = { ...BLANK, category: "hiker" };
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
