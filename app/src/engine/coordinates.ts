/** Reads coordinates the way people write them: 45.3736, -121.696 / 45.3736 N, 121.6960 W / 45°22'25"N 121°41'46"W */
import type { LngLat } from "./grid";

const NUMBER = String.raw`(\d{1,3}(?:\.\d+)?)\s*(?:°|º|deg)?\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″”]|'')\s*)?`;
const PAIR = new RegExp(String.raw`(?<![\d.])([NSns])?\s*([-+−])?${NUMBER}([NSns])?\s*[,;/ ]\s*([EWew])?\s*([-+−])?${NUMBER}([EWew])?(?![\d.])`, "g");

export function findCoordinates(text: string): LngLat | null {
  for (const m of text.matchAll(PAIR)) {
    const value = (at: number) => Number(m[at]) + Number(m[at + 1] ?? 0) / 60 + Number(m[at + 2] ?? 0) / 3600;
    const north = m[1] ?? m[6];
    const east = m[7] ?? m[12];
    // without a hemisphere letter two whole numbers could be anything, such as an age and a time
    const exact = (/\.\d{2,}/.test(m[3]) && /\.\d{2,}/.test(m[9])) || (north && east);
    if (!exact) continue;
    const minus = (sign?: string) => sign === "-" || sign === "−";
    const lat = value(3) * (minus(m[2]) || /s/i.test(north ?? "") ? -1 : 1);
    const lng = value(9) * (minus(m[8]) || /w/i.test(east ?? "") ? -1 : 1);
    if (Math.abs(lat) <= 85 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

/** Mostly digits: an attempt at coordinates or a grid reference, which a place search would only misread. */
export const looksNumeric = (text: string) => (text.match(/\d/g)?.length ?? 0) >= 6 && (text.match(/\p{L}/gu)?.length ?? 0) <= 6;
