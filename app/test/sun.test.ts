import { expect, test } from "bun:test";
import { isDark, sunHeight } from "../src/engine/sun";

test("sun height matches known positions", () => {
  // solstice noon: 90 - latitude + 23.44
  expect(sunHeight({ lat: 40, lng: 0 }, new Date("2026-06-21T12:02:00Z"))).toBeCloseTo(73.4, 0);
  expect(sunHeight({ lat: 40, lng: 0 }, new Date("2026-12-21T11:58:00Z"))).toBeCloseTo(26.6, 0);
  // the equator at the equinox: the sun sets close to 18:00 local solar time
  expect(Math.abs(sunHeight({ lat: 0, lng: 0 }, new Date("2026-03-20T18:07:00Z")))).toBeLessThan(1);
});

test("dark at night, light by day, on both sides of the world", () => {
  const when = new Date("2026-12-24T14:00:00Z");
  expect(isDark({ lat: 37.6, lng: 127 }, when)).toBe(true); // 23:00 in Seoul
  expect(isDark({ lat: 44.2, lng: -73.9 }, when)).toBe(false); // 9:00 in New York
  expect(isDark({ lat: 78.2, lng: 15.6 }, new Date("2026-12-24T11:00:00Z"))).toBe(true); // polar night
});
