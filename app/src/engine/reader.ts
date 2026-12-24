/** Reads a missing-person report or field message on the device. Nothing is sent anywhere. */
import * as ort from "onnxruntime-web/wasm";
import { lastSeen, parseAge, parseHeading } from "./times";

export type Intent = "report" | "searched" | "clue" | "sighting" | "found" | "other";
export type Category = "hiker" | "dementia" | "child" | "autism" | "hunter" | "despondent" | "unknown";
export type Span = { label: "AGE" | "LAST_SEEN" | "PLACE" | "ITEM" | "HEADING" | "CONDITION" | "COVERAGE"; text: string; start: number; end: number; p: number };
export type Reading = { intent: Intent; intentP: number; category: Category; categoryP: number; spans: Span[]; age: number | null; lastSeen: Date | null; heading: number | null };

export type ReaderFile = { pieces: string[]; scores: number[]; intents: Intent[]; categories: Category[]; labels: Span["label"][] };
/** Offsets are UTF-16 positions in the original text; start equals end for a piece that covers only a space. */
export type Piece = { id: number; start: number; end: number };

const UNKNOWN = 3, WINDOW = 254, STRIDE = 190;
/** Spans the model is less sure of are dropped. Chosen on the dev set. */
const MIN_P = 0.6;
const INVISIBLE = /[\x00-\x08\x0E-\x1F\x7F-\x9F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFE00-\uFE0F\uFEFF]/;
const CLUSTER = /[^\p{M}\uFF9E\uFF9F\u1160-\u11FF][\p{M}\uFF9E\uFF9F\u1160-\u11FF]*|[^]/gu;

/** Lower-cases a message typed mostly in capitals. Positions never change. */
function fold(text: string): string {
  const up = text.match(/\p{Lu}/gu)?.length ?? 0, low = text.match(/\p{Ll}/gu)?.length ?? 0;
  if (up < 8 || up < 3 * low) return text;
  return text.replace(/\p{Lu}/gu, (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; });
}

/** SentencePiece unigram segmentation: the split of each word with the highest total score. */
export class Tokenizer {
  private ids = new Map<string, number>();
  private longest = 1;
  private floor: number;

  constructor(pieces: string[], private scores: number[]) {
    pieces.forEach((p, i) => { this.ids.set(p, i); this.longest = Math.max(this.longest, p.length); });
    this.floor = scores.reduce((a, b) => Math.min(a, b), 0) - 10;
  }

  encode(text: string): Piece[] {
    // Normalised characters with their source ranges; runs of space become one word mark.
    const chars: string[] = [], from: number[] = [], to: number[] = [], words: number[] = [];
    let gap = true;
    for (const m of fold(text).matchAll(CLUSTER)) {
      const src = m[0].replace(new RegExp(INVISIBLE, "g"), "");
      if (!src) continue;
      for (const c of src.normalize("NFKC")) {
        if (/\s/.test(c)) { gap = true; continue; }
        if (gap) { words.push(chars.length); chars.push("▁"); from.push(m.index); to.push(chars.length === 1 ? m.index + m[0].length : m.index); gap = false; }
        chars.push(c); from.push(m.index); to.push(m.index + m[0].length);
      }
    }
    words.push(chars.length);
    const out: Piece[] = [];
    for (let w = 0; w + 1 < words.length; w++) this.word(chars, from, to, words[w], words[w + 1], out);
    return out;
  }

  private word(chars: string[], from: number[], to: number[], a: number, b: number, out: Piece[]) {
    const n = b - a, best = new Float64Array(n + 1).fill(-Infinity), prev = new Int32Array(n + 1), id = new Int32Array(n + 1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      let s = "", single = false;
      for (let j = i; j < n && s.length < this.longest; j++) {
        s += chars[a + j];
        const k = this.ids.get(s);
        if (k === undefined) continue;
        if (j === i) single = true;
        const v = best[i] + this.scores[k];
        if (v > best[j + 1]) { best[j + 1] = v; prev[j + 1] = i; id[j + 1] = k; }
      }
      if (!single && best[i] + this.floor > best[i + 1]) { best[i + 1] = best[i] + this.floor; prev[i + 1] = i; id[i + 1] = UNKNOWN; }
    }
    const at = out.length;
    for (let e = n; e > 0; e = prev[e]) {
      const s = prev[e];
      if (id[e] === UNKNOWN && out.length > at && out[out.length - 1].id === UNKNOWN) out[out.length - 1].start = from[a + s];
      else out.push({ id: id[e], start: from[a + s], end: to[a + e - 1] });
    }
    for (let i = at, j = out.length - 1; i < j; i++, j--) [out[i], out[j]] = [out[j], out[i]];
  }
}

function softmax(x: Float32Array, at: number, n: number): Float32Array {
  const y = x.slice(at, at + n);
  let top = -Infinity, sum = 0;
  for (const v of y) top = Math.max(top, v);
  for (let i = 0; i < n; i++) sum += y[i] = Math.exp(y[i] - top);
  for (let i = 0; i < n; i++) y[i] /= sum;
  return y;
}

/** Best label path in which an inside tag only follows its own label. Tag 0 is outside; label k has 2k+1 (begin) and 2k+2 (inside). */
function decode(p: Float32Array[]): number[] {
  const T = p[0]?.length ?? 0, back: Int8Array[] = [];
  let score = new Float64Array(T);
  p.forEach((q, i) => {
    const next = new Float64Array(T), from = new Int8Array(T);
    let top = 0;
    for (let t = 1; t < T; t++) if (score[t] > score[top]) top = t;
    for (let t = 0; t < T; t++) {
      let f = top;
      if (t && t % 2 === 0) f = score[t] >= score[t - 1] ? t : t - 1;
      const start = i === 0 ? (t && t % 2 === 0 ? -1e9 : 0) : score[f];
      next[t] = start + Math.log(q[t] + 1e-12); from[t] = f;
    }
    back.push(from); score = next;
  });
  let t = score.indexOf(Math.max(...score));
  const path = new Array<number>(p.length);
  for (let i = p.length - 1; i >= 0; i--) { path[i] = t; t = back[i][t]; }
  return path;
}

const LATIN = /[\p{Script=Latin}\d]/u, EDGE = /[\s.,;:!?。、，．！？"'「」()（）[\]·…-]/;

function spansOf(text: string, pieces: Piece[], probs: Float32Array[], labels: Span["label"][]): Span[] {
  const spans: Span[] = [];
  const real = pieces.map((_, i) => i).filter((i) => pieces[i].end > pieces[i].start);
  const path = decode(real.map((i) => probs[i]));
  for (let i = 0; i < path.length; i++) {
    if (!path[i]) continue;
    const k = (path[i] - 1) >> 1;
    let j = i, sum = 0;
    do { const q = probs[real[j]]; sum += q[2 * k + 1] + q[2 * k + 2]; j++; } while (j < path.length && path[j] === 2 * k + 2);
    let start = pieces[real[i]].start, end = pieces[real[j - 1]].end;
    // A word in Latin script is taken whole.
    while (start > (spans.at(-1)?.end ?? 0) && LATIN.test(text[start]) && LATIN.test(text[start - 1]) && /\p{L}/u.test(text[start]) === /\p{L}/u.test(text[start - 1])) start--;
    while (end < text.length && LATIN.test(text[end - 1]) && LATIN.test(text[end]) && /\p{L}/u.test(text[end]) === /\p{L}/u.test(text[end - 1])) end++;
    while (start < end && EDGE.test(text[start])) start++;
    while (end > start && EDGE.test(text[end - 1]) && !/\b[ap]\.m\.$/i.test(text.slice(start, end))) end--;
    const last = spans.at(-1), p = sum / (j - i);
    if (last && labels[k] === "LAST_SEEN" && last.label === "LAST_SEEN" && /^\s*$/.test(text.slice(last.end, start))) // "right" + "around 11"
      Object.assign(last, { end, text: text.slice(last.start, end), p: Math.min(last.p, p) });
    else if (end > start) spans.push({ label: labels[k], text: text.slice(start, end), start, end, p });
    i = j - 1;
  }
  return spans.filter((s) => s.p >= MIN_P);
}

const download = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (${r.status})`);
  return r.arrayBuffer();
};

/** Loads reader.json and reader.onnx from `base`, which ends with a slash. */
export async function loadReader(base: string, fetchFile: (url: string) => Promise<ArrayBuffer> = download): Promise<{ read(text: string, now?: Date): Promise<Reading> }> {
  ort.env.wasm.numThreads = 1; // more threads would need cross-origin isolation
  const [meta, model] = await Promise.all([fetchFile(`${base}reader.json`), fetchFile(`${base}reader.onnx`)]);
  const file = JSON.parse(new TextDecoder().decode(meta)) as ReaderFile;
  const tokenizer = new Tokenizer(file.pieces, file.scores);
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ["wasm"] });
  const width = 2 * file.labels.length + 1;
  let queue: Promise<unknown> = Promise.resolve(); // the session runs one message at a time

  async function run(pieces: Piece[]) {
    const ids = BigInt64Array.from([0, ...pieces.map((p) => p.id), 2], BigInt);
    const out = await session.run({ ids: new ort.Tensor("int64", ids, [1, ids.length]) });
    return { tags: out.tags.data as Float32Array, intent: out.intent.data as Float32Array, category: out.category.data as Float32Array };
  }

  async function read(text: string, now = new Date()): Promise<Reading> {
    const pieces = tokenizer.encode(text), probs: Float32Array[] = [];
    let intent: Float32Array = new Float32Array(), category: Float32Array = new Float32Array();
    for (let s = 0; s === 0 || s + WINDOW - STRIDE < pieces.length; s += STRIDE) {
      const part = pieces.slice(s, s + WINDOW), out = await run(part);
      // In the overlap of two windows each piece keeps the window where it is further from the edge.
      const skip = s ? (WINDOW - STRIDE) / 2 : 0;
      probs.length = Math.min(probs.length, s + skip);
      for (let i = skip; i < part.length; i++) probs.push(softmax(out.tags, (i + 1) * width, width));
      const c = softmax(out.category, 0, file.categories.length), unknown = file.categories.indexOf("unknown");
      if (s === 0) { intent = softmax(out.intent, 0, file.intents.length); category = c; }
      else if (category[unknown] > 0.5 && c[unknown] < 0.5) category = c;
    }
    const top = (x: Float32Array) => x.indexOf(Math.max(...x));
    const i = top(intent), c = top(category), spans = spansOf(text, pieces, probs, file.labels);
    const of = (l: Span["label"]) => spans.filter((s) => s.label === l).map((s) => s.text);
    const first = <T>(xs: string[], f: (s: string) => T | null) => { for (const x of xs) { const v = f(x); if (v !== null) return v; } return null; };
    return { intent: file.intents[i], intentP: intent[i], category: file.categories[c], categoryP: category[c], spans, age: first(of("AGE"), parseAge), lastSeen: lastSeen(of("LAST_SEEN"), now), heading: first(of("HEADING"), parseHeading) };
  }

  return {
    read(text, now) {
      const next = queue.then(() => read(text, now));
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
