import { expect, test } from "bun:test";
import { findCoordinates, looksNumeric } from "../src/engine/coordinates";

const near = (text: string, lat: number, lng: number) => {
  const p = findCoordinates(text);
  expect(p?.lat).toBeCloseTo(lat, 3);
  expect(p?.lng).toBeCloseTo(lng, 3);
};

test("reads the usual ways of writing coordinates", () => {
  near("45.3736, -121.6960", 45.3736, -121.696);
  near("45.3736 -121.6960", 45.3736, -121.696);
  near("45.3736 N, 121.6960 W", 45.3736, -121.696);
  near("N 45.3736, W 121.6960", 45.3736, -121.696);
  near("33.7278° S 150.3119° E", -33.7278, 150.3119);
  near(`45°22'25"N 121°41'46"W`, 45.37361, -121.69611);
  near("45 N, 121 W", 45, -121);
  near("−33.7278, 150.3119", -33.7278, 150.3119);
});

test("finds coordinates inside a report", () => {
  near("Woman, 81, walked out of her house at 45.3736, -121.6960 at 9:30 this morning.", 45.3736, -121.696);
});

test("does not read other numbers as a place", () => {
  for (const text of ["age 34, 180 cm", "missing since 14:30, 2 people", "Marcy Dam", "95.1234, 20.1234", "12.5, 30"]) expect(findCoordinates(text)).toBeNull();
  expect(looksNumeric("18T WM 80735 95641")).toBe(true);
  expect(looksNumeric("Route 66 diner")).toBe(false);
});
