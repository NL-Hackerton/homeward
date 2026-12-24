import { expect, test } from "bun:test";
import { fromScene, toScene } from "../src/engine/zone";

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
