/** Runs the walk for one walker type, so that types are computed side by side. */
import type { Grid } from "./grid";
import { Policy, prepare, walk, type WalkInput, type WalkWeights } from "./walk";

export type StepperRequest = { id: number; grid?: Grid; weights?: WalkWeights; type?: number; input?: WalkInput };

let policy: Policy;
let steps = 0;

self.onmessage = (e: MessageEvent<StepperRequest>) => {
  const { id, grid, weights, type, input } = e.data;
  if (grid && weights) {
    policy = new Policy(prepare(grid), weights, type!);
    steps = weights.steps;
  }
  const ends = input ? walk([policy], steps, input) : [];
  self.postMessage({ id, ends }, { transfer: ends.map((p) => p.buffer) });
};
