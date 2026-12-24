/** Matches a place named in a message to a feature on the loaded map. */
import { N, type Place } from "./grid";

const simplify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\b(the|el|la|los|las)\b/g, " ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().normalize("NFC");

function similarity(want: string, have: string): number {
  if (have === want) return 2;
  const cover = Math.min(have.length, want.length) / Math.max(have.length, want.length);
  // "Marcy Brook crossing" contains the whole map name; "the lake" is only a part of "Lake Road" and needs more in common
  if (have.length > 2 && want.includes(have) && cover >= 0.4) return 1 + cover;
  if (want.length > 2 && have.includes(want) && cover >= 0.55) return 1 + cover;
  const a = new Set(want.split(" "));
  const b = new Set(have.split(" "));
  return [...a].filter((w) => b.has(w)).length / Math.max(a.size, b.size);
}

export function findPlace(places: Place[], name: string): Place | null {
  const want = simplify(name);
  if (want.length < 2) return null;
  let best: Place | null = null;
  let top = 0;
  for (const place of places) {
    const have = simplify(place.name);
    const score = have ? similarity(want, have) : 0;
    if (score < 0.6) continue;
    const near = Math.min(...place.cells.map((c) => Math.hypot(((c / N) | 0) - N / 2, (c % N) - N / 2)));
    const total = score - near / 2000; // between equal names, the closer one
    if (total > top) {
      top = total;
      best = place;
    }
  }
  return best;
}
