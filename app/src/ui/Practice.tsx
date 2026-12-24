import { useState } from "preact/hooks";
import type { LngLat } from "../engine/grid";
import { CELL, HALF, LAT_SCALE, lngScale, toCell, toLngLat } from "../engine/grid";
import cases from "./practice.json";
import * as s from "./store";

const PICKS = 5;
type Case = { id: number; from: LngLat; find: LngLat };
type Score = { you: boolean; homeward: number; rings: number; km: number };

/** Try to find someone in five 1 km squares, then see how both maps would have done. Coordinates only, from published data. */
export function Practice() {
  const [current, setCurrent] = useState<Case | null>(null);
  const [picks, setPicks] = useState<LngLat[]>([]);
  const [score, setScore] = useState<Score | null>(null);
  const [tally, setTally] = useState({ played: 0, you: 0, homeward: 0, rings: 0 });

  const open = async (c: Case) => {
    setCurrent(c);
    setPicks([]);
    setScore(null);
    s.map.unpin("pick");
    s.map.pin("find", null, "", "");
    await s.practiceQuery(c.from);
    if (s.error.value) return;
    s.phase.value = "practice";
    s.map.showProbability(null);
    s.map.showTeams([], []);
    s.map.walkers.clear();
    const chosen: LngLat[] = [];
    s.map.onTap = (p) => {
      const cell = toCell(c.from, p);
      if (!cell || chosen.length >= PICKS) return;
      // snap to a 1 km square that starts at the planning point
      const at = toLngLat(c.from, Math.floor(cell.row / 10) * 10 + 4.5, Math.floor(cell.col / 10) * 10 + 4.5);
      if (chosen.some((q) => Math.abs(q.lat - at.lat) < 1e-6 && Math.abs(q.lng - at.lng) < 1e-6)) return;
      chosen.push(at);
      s.map.pin(`pick${chosen.length}`, at, "pin pin-pick", `${chosen.length}`);
      setPicks([...chosen]);
    };
  };

  const reveal = async () => {
    const c = current!;
    const r = await s.replay(c.find);
    const dx = (c.find.lng - c.from.lng) * lngScale(c.from.lat);
    const dy = (c.find.lat - c.from.lat) * LAT_SCALE;
    const square = (p: LngLat) => {
      const q = toCell(c.from, p)!;
      return `${Math.floor(q.row / 10)}/${Math.floor(q.col / 10)}`;
    };
    const target = `${Math.floor(Math.floor((HALF - dy) / CELL) / 10)}/${Math.floor(Math.floor((dx + HALF) / CELL) / 10)}`;
    const you = picks.some((p) => square(p) === target);
    setScore({ you, homeward: r.homeward, rings: r.rings, km: Math.hypot(dx, dy) / 1000 });
    setTally((t) => ({ played: t.played + 1, you: t.you + +you, homeward: t.homeward + +(r.homeward <= PICKS), rings: t.rings + +(r.rings <= PICKS) }));
    s.map.pin("find", c.find, "pin pin-find", "Found here");
    s.view.value = "homeward";
    s.show();
    s.map.map.easeTo({ center: [(c.from.lng + c.find.lng) / 2, (c.from.lat + c.find.lat) / 2], duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200 });
  };

  const leave = () => {
    s.map.unpin("pick");
    s.map.pin("find", null, "", "");
    s.map.onTap = s.tapped;
    s.restart();
  };
  const next = () => open(cases[(cases.findIndex((c) => c.id === current?.id) + 1) % cases.length]);

  if (s.phase.value === "loading") return null;
  return (
    <div class="stack">
      <div>
        <h1>Beat the map</h1>
        <p class="lead">{cases.length} real searches for lost hikers that the model never learned from. Choose {PICKS} squares of 1 km&sup2; to search, then see where the person was found.</p>
      </div>
      {!current && <button type="button" class="primary" onClick={() => open(cases[0])}>Start the first search</button>}
      {current && !score && (
        <>
          <p>The hiker was last known at the marked point. Tap the map to place your squares. <b>{PICKS - picks.length} left.</b></p>
          <div class="row">
            <button type="button" class="primary" disabled={picks.length < PICKS} onClick={reveal}>Show where they were found</button>
            <button type="button" onClick={() => open(current)} disabled={!picks.length}>Clear squares</button>
          </div>
        </>
      )}
      {score && (
        <>
          <p class="figure">{score.you ? <b>You found them.</b> : <b>Not in your squares.</b>} They were {score.km.toFixed(1)} km away in a straight line.</p>
          <table class="compare">
            <caption>Ground searched before reaching the person</caption>
            <tbody>
              <tr><th scope="row">Homeward</th><td>{score.homeward.toFixed(1)} km&sup2;</td></tr>
              <tr><th scope="row">Distance rings</th><td>{score.rings.toFixed(1)} km&sup2;</td></tr>
            </tbody>
          </table>
          <button type="button" class="primary" onClick={next}>Next search</button>
          <p class="hint">Found within {PICKS} km&sup2; so far: you {tally.you}, Homeward {tally.homeward}, rings {tally.rings}, of {tally.played}.</p>
        </>
      )}
      <p class="hint">Locations from Hashimoto et al. 2022 (CC BY 4.0). No names, dates or outcomes are shown.</p>
      <button type="button" class="link" onClick={leave}>Leave practice</button>
    </div>
  );
}
