import { expect, test } from "bun:test";
import { lastSeen } from "../src/engine/times";

test("the example reports give a useful time missing at any hour of the day", () => {
  for (let hour = 0; hour < 24; hour++) {
    const now = new Date(2026, 11, 26, hour, 20);
    for (const phrase of ["around 1pm yesterday", "어제 오후 2시쯤", "ayer a las 9 de la mañana"]) {
      const missing = (now.getTime() - lastSeen([phrase], now)!.getTime()) / 3600000;
      expect(missing).toBeGreaterThan(9);
      expect(missing).toBeLessThan(40);
    }
  }
});
