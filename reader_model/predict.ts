/** Runs the browser runtime over a JSONL file. usage: bun predict.ts MODEL_DIR/ ROWS.jsonl OUT.json */
import { loadReader } from "../app/src/engine/reader";

const [dir, rows, out] = Bun.argv.slice(2);
const t0 = performance.now();
const reader = await loadReader(dir, (url) => Bun.file(url).arrayBuffer());
const load = performance.now() - t0;
const now = new Date(2026, 11, 24, 17, 0);
await reader.read("warm up", now);
const ms: number[] = [], results = [];
for (const line of (await Bun.file(rows).text()).trim().split("\n")) {
  const { text } = JSON.parse(line);
  const t = performance.now();
  const r = await reader.read(text, now);
  ms.push(performance.now() - t);
  // Python counts code points, JavaScript UTF-16 units.
  const cp = (i: number) => [...text.slice(0, i)].length;
  results.push({ ...r, spans: r.spans.map((s) => [cp(s.start), cp(s.end), s.label, +s.p.toFixed(3)]) });
}
ms.sort((a, b) => a - b);
await Bun.write(out, JSON.stringify({ load_ms: Math.round(load), median_ms: +ms[ms.length >> 1].toFixed(1), p95_ms: +ms[Math.floor(ms.length * 0.95)].toFixed(1), results }));
