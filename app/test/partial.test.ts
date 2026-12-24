import { expect, test } from "bun:test";
import { coversPart, shorterNames } from "../src/engine/partial";

test("notices when only part of a place was searched", () => {
  for (const s of ["swept the Mist Trail up to Emerald Pool, nothing", "searched half of the lake shore", "between the dam and the bridge, no sign", "댐까지 수색 완료, 없음", "橋まで捜索、発見なし", "revisado hasta el puente"]) expect(coversPart(s)).toBe(true);
  for (const s of ["Team 2 finished Marcy Brook twice, nothing found", "footprints at Indian Falls", "정릉천 수색 완료, 없음"]) expect(coversPart(s)).toBe(false);
});

test("a long phrase falls back to the names inside it", () => {
  expect(shorterNames("Mist Trail trailhead near Vernal Fall")[0]).toBe("Vernal Fall");
  expect(shorterNames("picnic area near Echo Point")[0]).toBe("Echo Point");
  expect(shorterNames("Adirondak Loj trailhead")).toEqual(["Adirondak Loj"]);
  expect(shorterNames("Marcy Dam")).toEqual([]);
});
