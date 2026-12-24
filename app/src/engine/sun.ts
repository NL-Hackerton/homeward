import type { LngLat } from "./grid";

const RAD = Math.PI / 180;

/** Height of the sun above the horizon in degrees, good to about half a degree. */
export function sunHeight(at: LngLat, when: Date): number {
  const d = when.getTime() / 86400000 - 10957.5; // days since noon on 1 January 2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = 23.439 * RAD;
  const rise = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l));
  const tilt = Math.asin(Math.sin(e) * Math.sin(l));
  const hour = (280.46062 + 360.98564737 * d + at.lng) * RAD - rise;
  return Math.asin(Math.sin(at.lat * RAD) * Math.sin(tilt) + Math.cos(at.lat * RAD) * Math.cos(tilt) * Math.cos(hour)) / RAD;
}

/** Past civil twilight, when a searcher needs a lamp. */
export const isDark = (at: LngLat, when: Date) => sunHeight(at, when) < -6;
