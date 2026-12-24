import { expect, test } from "bun:test";
import { clockAt, fromScene, stampAt, toScene, zoneAt } from "../src/engine/zone";

test("a clock time at the scene becomes the right moment", () => {
  // 1 pm in New York in winter is 18:00 UTC, in summer 17:00 UTC
  expect(fromScene(new Date(2026, 11, 24, 13, 0), "America/New_York").toISOString()).toBe("2026-12-24T18:00:00.000Z");
  expect(fromScene(new Date(2026, 6, 24, 13, 0), "America/New_York").toISOString()).toBe("2026-07-24T17:00:00.000Z");
  expect(fromScene(new Date(2026, 11, 24, 14, 0), "Asia/Seoul").toISOString()).toBe("2026-12-24T05:00:00.000Z");
});

test("shown and real times convert both ways", () => {
  const real = new Date("2026-12-24T14:30:00Z");
  for (const zone of ["America/New_York", "Asia/Seoul", "Australia/Sydney", "Asia/Kathmandu"]) expect(fromScene(toScene(real, zone), zone).getTime()).toBe(real.getTime());
  expect(toScene(real, "Asia/Kathmandu").getHours()).toBe(20);
  expect(toScene(real, "Asia/Kathmandu").getMinutes()).toBe(15);
});

test("the handover names the time at the scene, whatever the device", () => {
  const seen = fromScene(new Date(2026, 11, 23, 13, 0), "America/New_York");
  expect(stampAt(seen, "America/New_York")).toMatch(/^Dec 23, 2026,? (at )?1:00\sPM \(America\/New York\)$/);
  expect(clockAt(seen, "Asia/Seoul")).toBe("03:00");
});

test("the zone comes from the point", () => {
  const at = (lat: number, lng: number) => fromScene(new Date(2026, 11, 24, 12, 0), zoneAt({ lat, lng })).getUTCHours();
  expect(at(39.74, -104.99)).toBe(19); // Denver
  expect(at(54.54, -2.95)).toBe(12); // Glenridding
  expect(at(37.61, 127)).toBe(3); // Seoul
  expect(at(44.16, -73.95)).toBe(17); // Adirondacks
});
