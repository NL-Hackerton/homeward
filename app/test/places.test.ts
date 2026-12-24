import { expect, test } from "bun:test";
import { N } from "../src/engine/grid";
import { findPlace } from "../src/engine/places";

const at = (name: string, away = 5) => ({ name, kind: "waterway", cells: [(N / 2) * N + N / 2 + away] });
const map = [at("Marcy Brook"), at("Lake Road"), at("Avalanche Pass Trail"), at("Pe\u00f1alara"), at("\uc815\ub989\ucc9c"), at("\u9ad8\u5c3e\u5c71"), at("Mill Creek", 100), { ...at("Mill Creek", 9), kind: "near" }];

test("finds the feature a message is about", () => {
  for (const [said, meant] of [
    ["marcy brook", "Marcy Brook"], ["the Marcy Brook crossing", "Marcy Brook"], ["Avalanche Pass", "Avalanche Pass Trail"], ["Penalara", "Pe\u00f1alara"],
    ["\uc815\ub989\ucc9c \uc0b0\ucc45\ub85c", "\uc815\ub989\ucc9c"], ["\u9ad8\u5c3e\u5c71", "\u9ad8\u5c3e\u5c71"],
  ]) expect(findPlace(map, said)?.name).toBe(meant);
  expect(findPlace(map, "Mill Creek")?.kind).toBe("near");
});

test("does not guess from a shared common word", () => {
  for (const said of ["the lake", "the trail", "old quarry", "a", ""]) expect(findPlace(map, said)).toBeNull();
});
