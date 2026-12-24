import { useState } from "preact/hooks";
import type { LngLat } from "../engine/grid";
import { LAT_SCALE, lngScale, N, toCell } from "../engine/grid";
import cases from "./practice.json";
import * as s from "./store";

const PICKS = 5;
type Case = { id: number; from: LngLat; find: LngLat };
type Score = { you: boolean; homeward: number; rings: number; km: number };

/** Top-left cell of the 1 km square that holds a point. */
function squareOf(from: LngLat, p: LngLat): number | null {
  const cell = toCell(from, p);
  if (!cell) return null;
  const row = Math.floor((cell.row - 3) / 10) * 10 + 3;
  const col = Math.floor((cell.col - 3) / 10) * 10 + 3;
  return row < 0 || col < 0 || row + 10 > N || col + 10 > N ? null : row * N + col;
}

/** Try to find someone in five 1 km squares, then see how both maps would have done. Coordinates only, from published data. */
export function Practice() {
  const [current, setCurrent] = useState<Case | null>(null);
  const [picks, setPicks] = useState<number[]>([]);
  const [failed, setFailed] = useState<Case | null>(null);
  const [act, setAct] = useState({ add: () => {}, clear: () => {} });
  const [score, setScore] = useState<Score | null>(null);
  const [tally, setTally] = useState({ played: 0, you: 0, homeward: 0, rings: 0 });

  const open = async (c: Case) => {
    s.map.onTap = () => {};
    setCurrent(null);
    setFailed(null);
    setPicks([]);
    setScore(null);
    s.map.showSquares([]);
    s.map.pin("find", null, "", "");
    s.map.showProbability(null);
    await s.practiceQuery(c.from);
    if (!s.practising.value) return;
    if (s.phase.value !== "practice" || s.error.value) return setFailed(c);
    setCurrent(c);
    s.map.walkers.clear();
    let chosen: number[] = [];
    const place = (p: LngLat) => {
      const corner = squareOf(c.from, p);
      if (corner === null) return;
      if (chosen.includes(corner)) chosen = chosen.filter((q) => q !== corner);
      else if (chosen.length < PICKS) chosen = [...chosen, corner];
      s.map.showSquares(chosen);
      setPicks(chosen);
    };
    s.map.onTap = place;
    setAct({
      add: () => {
        const corner = squareOf(c.from, s.mapCentre());
        if (corner !== null && !chosen.includes(corner)) place(s.mapCentre());
      },
      clear: () => {
        chosen = [];
        s.map.showSquares(chosen);
        setPicks(chosen);
      },
    });
  };

  const reveal = async () => {
    const c = current!;
    const r = await s.replay(c.find);
    const dx = (c.find.lng - c.from.lng) * lngScale(c.from.lat);
    const dy = (c.find.lat - c.from.lat) * LAT_SCALE;
    const you = picks.includes(squareOf(c.from, c.find)!);
    setScore({ you, homeward: r.homeward, rings: r.rings, km: Math.hypot(dx, dy) / 1000 });
    setTally((t) => ({ played: t.played + 1, you: t.you + +you, homeward: t.homeward + +(r.homeward <= PICKS), rings: t.rings + +(r.rings <= PICKS) }));
    s.map.pin("find", c.find, "pin pin-find", "Found here");
    s.view.value = "homeward";
    s.show();
    s.map.map.easeTo({ center: [(c.from.lng + c.find.lng) / 2, (c.from.lat + c.find.lat) / 2], duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200 });
  };

  const leave = () => {
    s.map.showSquares([]);
    s.map.pin("find", null, "", "");
    s.map.onTap = s.tapped;
    s.restart();
  };
  const next = () => open(cases[(cases.findIndex((c) => c.id === current?.id) + 1) % cases.length]);

  return (
    <div class="stack" hidden={s.phase.value === "loading"}>
      <div>
        <h1 tabIndex={-1}>Beat the map</h1>
        <p class="lead">{cases.length} real searches for lost hikers that the model never learned from. Choose {PICKS} squares of 1 km&sup2; to search, then see where the person was found. They come in order of distance, nearest first.</p>
      </div>
      {failed && <p class="problem">This area did not load. <button type="button" class="link" onClick={() => open(failed)}>Try again</button></p>}
      {!current && !failed && <button type="button" class="primary" onClick={() => open(cases[0])}>Start the first search</button>}
      {current && !score && (
        <>
          <p>The hiker was last known at the marked point. Tap the map to place your squares, tap again to remove one. <b>{PICKS - picks.length} left.</b></p>
          <div class="row">
            <button type="button" class="primary" disabled={picks.length < PICKS} onClick={reveal}>Show where they were found</button>
            <button type="button" disabled={picks.length >= PICKS} onClick={act.add}>Add square at map centre</button>
            <button type="button" onClick={act.clear} disabled={!picks.length}>Clear squares</button>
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
