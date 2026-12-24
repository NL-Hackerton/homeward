import { coversPart } from "../engine/partial";
import { UNTESTED } from "./handover";
import { clockAt, fromScene, toScene, ZONES } from "../engine/zone";
import { useEffect, useRef, useState } from "preact/hooks";
import { type Category, detection, type Setting } from "../engine/search";
import { CLUE_LIMIT } from "../engine/limits";
import { EXAMPLES } from "./examples";
import { briefing, download, formatPoint, gpx } from "./handover";
import { TEAM_COLOURS } from "./map";
import * as s from "./store";

const WHO: { id: Category; label: string }[] = [
  { id: "hiker", label: "Hiker or walker" }, { id: "dementia", label: "Person with dementia" }, { id: "child", label: "Child" }, { id: "autism", label: "Autistic person" },
  { id: "hunter", label: "Hunter or forager" }, { id: "despondent", label: "Person in distress" }, { id: "unknown", label: "Not known" },
];
const percent = (v: number) => (v >= 0.0995 ? `${Math.round(v * 100)}%` : `${(v * 100).toFixed(1)}%`);
/** Value for a date field, in the time of the scene. */
const fieldTime = (real: Date) => {
  const d = toScene(real, s.zone.value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export function ReportStep() {
  const [text, setText] = useState(s.report.value.text);
  const r = s.report.value;
  const read = s.reading.value !== null;
  const set = (patch: Partial<s.Report>) => (s.report.value = { ...s.report.value, ...patch });
  return (
    <form class="stack" onSubmit={(e) => { e.preventDefault(); void s.begin(); }}>
      <div>
        <h1 tabIndex={-1}>Where to search first</h1>
        <p class="lead">Paste a missing-person report. Homeward maps where that person is most likely to be, from how people were really found.</p>
        <p class="proof">On 226 real searches it had never seen, half would have been reached within <b>5.8 km&sup2;</b>. Distance rings needed 8.6 km&sup2;.</p>
      </div>
      {s.savedSearch.value && (
        <div class="notice">
          <p>Your last search is still on this device: {s.savedSearch.value.pointName.split(",")[0] || s.savedSearch.value.report.place || formatPoint(s.savedSearch.value.point)}, {s.savedSearch.value.log.length} field reports.</p>
          <div class="row"><button type="button" class="primary" disabled={!s.engineReady.value} onClick={() => s.continueSaved()}>Continue it</button><button type="button" onClick={() => s.forgetSaved()}>Delete it</button></div>
        </div>
      )}
      <p class="notice">Call your emergency number first. This is a planning aid for search managers.</p>
      <label class="field">
        <span>Missing-person report</span>
        <textarea rows={6} value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <span class="hint">Who, age, when and where they were last seen, clothing, health.</span>
      </label>
      <div class="chips" role="group" aria-label="Invented examples">
        {EXAMPLES.map((x) => (
          <button type="button" class="chip" key={x.label} onClick={() => { setText(x.text); s.report.value = { ...s.report.value, category: x.category }; s.setPoint(x.at, "", x.setting); s.map.flyTo(x.at, 12.6, 45); void s.readReport(x.text); }}>{x.label}</button>
        ))}
      </div>
      <button type="button" class={read ? "" : "primary"} disabled={text.trim().length < 8 || s.readerState.value !== "ready" || s.busy.value} onClick={() => s.readReport(text)}>
        {s.readerState.value === "loading" ? "Loading the reader\u2026" : read ? "Read again" : "Read report"}
      </button>
      {s.readerState.value === "failed" && <p class="problem" role="alert">The report reader did not load. Fill in the fields below, or <button type="button" class="link" onClick={() => s.prepareReader()}>try again</button>.</p>}
      <p class="hint">The report is read on this device and never sent anywhere.</p>

      <fieldset class="stack">
        <legend>{read ? "Check what was understood" : "Details"}</legend>
        <label class="field"><span>Who is missing</span>
          <select value={r.category} onChange={(e) => set({ category: e.currentTarget.value as Category })}>{WHO.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>
        </label>
        <div class="pair">
          <label class="field"><span>Age</span><input type="number" min={0} max={120} value={r.age ?? ""} onInput={(e) => set({ age: e.currentTarget.value === "" ? null : +e.currentTarget.value })} /></label>
          <label class="field"><span>Last seen</span><input type="datetime-local" value={r.lastSeen ? fieldTime(r.lastSeen) : ""} max={fieldTime(new Date())} onInput={(e) => set({ lastSeen: e.currentTarget.value ? fromScene(new Date(e.currentTarget.value), s.zone.value) : null })} /></label>
        </div>
        <label class="field"><span>Time zone there</span>
          <select value={s.zone.value} onChange={(e) => s.setZone(e.currentTarget.value)}>{[...new Set([s.zone.value, ...ZONES])].map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}</select>
        </label>
        {read && (
          <>
            <label class="field"><span>Wearing or carrying</span><input value={r.clothing} onInput={(e) => set({ clothing: e.currentTarget.value })} /></label>
            <label class="field"><span>Health and condition</span><input value={r.condition} onInput={(e) => set({ condition: e.currentTarget.value })} /></label>
            <label class="field"><span>Heading or destination</span><input value={r.heading} onInput={(e) => set({ heading: e.currentTarget.value })} />
              {r.heading && <span class="hint">Kept for the handover. The map does not use a plan, because plans change. If someone saw them on the way, add it under Field reports.</span>}
            </label>
          </>
        )}
        <div class="field">
          <label for="place">Last seen at</label>
          <div class="join">
            <input id="place" value={r.place} placeholder="Place name or coordinates" onInput={(e) => set({ place: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (r.place.trim()) void s.findPlace(r.place); } }} />
            <button type="button" disabled={!r.place.trim() || s.busy.value} onClick={() => s.findPlace(r.place)}>Find</button>
          </div>
          <p class="hint">{s.point.value ? <>{s.pointName.value && <b>{s.pointName.value}. </b>}Marked at {formatPoint(s.point.value)}. Tap the map to move it.</> : <>Tap the map, or find a place. Only the text in this field is sent to OpenStreetMap search.</>}</p>
        </div>
      </fieldset>
      {!s.point.value && read && <p class="problem">Add where they were last seen to continue.</p>}
      <button type="submit" class="primary" disabled={!s.point.value || s.busy.value || !s.engineReady.value}>Map the search</button>
      <button type="button" class="link" disabled={!s.engineReady.value} onClick={() => { s.practising.value = true; s.phase.value = "practice"; }}>Practise on real past searches</button>
    </form>
  );
}

export function Loading() {
  const { share, bytes } = s.progress.value;
  return (
    <div class="stack" role="status">
      <h1 tabIndex={-1}>Reading the ground</h1>
      <progress value={share} max={1} aria-label="Map data loaded" />
      <p>{share < 1 ? `Terrain, trails, roads and water for 25 by 25 km. ${Math.round(share * 100)}%, ${(bytes / 1e6).toFixed(1)} MB` : "Walking the ground in every direction\u2026"}</p>
      {!s.practising.value && <button type="button" onClick={() => s.editReport()}>Back to the report</button>}
    </div>
  );
}

function areaFor(map: Float32Array, share: number): number {
  const sorted = Float32Array.from(map).sort();
  let sum = 0;
  let n = 0;
  for (let i = sorted.length - 1; i >= 0 && sum < share; i--, n++) sum += sorted[i];
  return n / 100;
}

function WhyHere() {
  const id = s.chosen.value;
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current?.scrollIntoView({ block: "nearest" });
  }, [id, s.why.value]);
  if (id === null || !s.result.value) return null;
  const segment = s.result.value.segments[id];
  const w = s.why.value;
  return (
    <section class="card why" aria-live="polite" ref={card}>
      <header><h2>Why here</h2><button type="button" class="link" onClick={() => { const team = s.plan.value.findIndex((a) => a.segment.id === id); s.chosen.value = null; s.map.focus(null); document.querySelectorAll<HTMLElement>(".teams button.team")[team]?.focus(); }}>Close</button></header>
      <p class="figure"><b>{percent(segment.p)}</b> chance they are in this area of {(segment.cells.length / 100).toFixed(2)} km&sup2;</p>
      {w && (
        <ul>
          <li><b>{w.lift >= 1 ? `${w.lift.toFixed(1)} times more` : `${Math.round((1 - w.lift) * 100)}% less`}</b> likely than distance alone suggests.</li>
          <li><b>{w.walkers.toLocaleString()}</b> of {w.total.toLocaleString()} modelled walkers ended here.</li>
          {w.walkers > 0 && <li>They spent {percent(w.onWay)} of the way on roads and trails, {percent(w.onStream)} along streams and {percent(w.offTrail)} across open ground.</li>}
          {w.via.length > 0 && <li>Common routes: {w.via.map((v) => `${v.name} (${Math.round(v.share * 100)}%)`).join(", ")}.</li>}
          <li>{Math.abs(w.drop) < 15 ? "About level with" : `${Math.abs(Math.round(w.drop))} m ${w.drop < 0 ? "below" : "above"}`} the last seen point{w.places.length ? `, near ${w.places.join(", ")}` : ""}.</li>
        </ul>
      )}
    </section>
  );
}

function Teams() {
  const t = s.teams.value;
  const set = (patch: Partial<typeof t>) => { s.teams.value = { ...t, ...patch }; void s.replan(); };
  const number = (label: string, key: "count" | "people" | "hours", min: number, max: number) => (
    <label class="field"><span>{label}</span><input type="number" min={min} max={max} value={t[key]} onChange={(e) => set({ [key]: Math.min(max, Math.max(min, Math.round(+e.currentTarget.value || min))) })} /></label>
  );
  return (
    <section class="stack">
      <h2>Send teams</h2>
      <div class="trio">{number("Teams", "count", 0, 8)}{number("People each", "people", 1, 20)}{number("Hours", "hours", 1, 24)}</div>
      <label class="check"><input type="checkbox" checked={t.night} onChange={(e) => set({ night: e.currentTarget.checked })} /> Searching in the dark</label>
      <p class="hint">It is {s.dark.value ? "dark" : "light"} there now. Searchers see much less by lamp.</p>
      {s.plan.value.length === 0 ? <p class="hint">{t.count === 0 ? "Add a team to get assignments." : "No area can be reached and searched in that time. Add hours."}</p> : (
        <>
          <ol class="teams">
            {s.plan.value.map((a) => (
              <li key={a.team}>
                <button type="button" class="team" onClick={() => s.choose(a.segment.id)} aria-pressed={s.chosen.value === a.segment.id}>
                  <i style={{ background: TEAM_COLOURS[a.team % TEAM_COLOURS.length] }} aria-hidden="true">{a.team + 1}</i>
                  <span><b>Team {a.team + 1}</b> {(a.segment.cells.length / 100).toFixed(2)} km&sup2;, {Math.max(1, Math.round(a.travel * 60))} min walk in</span>
                  <span class="num"><b>{percent(a.segment.p)}</b> chance here<br />{percent(detection(a.segment, a.hours, t.people, t.night))} spotted if here</span>
                </button>
                {s.chosen.value === a.segment.id && <WhyHere />}
              </li>
            ))}
          </ol>
          <p>Together these teams have a <b>{percent(s.teamPos.value)}</b> chance of finding the person in {t.hours} hours.</p>
          <div class="row">
            <button type="button" onClick={() => download("homeward-teams.gpx", "application/gpx+xml", gpx())}>Download GPX</button>
            <button type="button" onClick={() => download("search-handover.html", "text/html", briefing())}>Download handover</button>
          </div>
        </>
      )}
    </section>
  );
}

function Field() {
  const [text, setText] = useState("");
  const [where, setWhere] = useState("");
  const d = s.draft.value;
  const effects = { searched: "Searched, nothing found", clue: "Clue or sighting", found: "Person found", note: "Note only" } as const;
  return (
    <section class="stack">
      <h2>Field reports</h2>
      {!d && (
        <form class="stack" onSubmit={(e) => { e.preventDefault(); void s.readMessage(text).then((ok) => { if (ok) setText(""); }); }}>
          <label class="field"><span>Radio message or text</span><textarea rows={2} value={text} onInput={(e) => setText(e.currentTarget.value)} /><span class="hint">For example: Team 2 finished Marcy Brook, nothing found</span></label>
          <button type="submit" disabled={text.trim().length < 4 || s.readerState.value !== "ready" || s.busy.value}>Read message</button>
        </form>
      )}
      {d && (
        <div class="card stack" role="group" aria-label="Check the message">
          <blockquote>{d.text}</blockquote>
          <label class="field"><span>Meaning</span>
            <select value={d.effect} onChange={(e) => s.setMeaning(e.currentTarget.value as s.Entry["effect"])}>
              {Object.entries(effects).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {(d.effect === "searched" || d.effect === "clue") && (
            <>
              {s.placeMissing.value ? (
                <div class="field">
                  <label for="where">Where was this?</label>
                  <div class="join"><input id="where" value={where} placeholder="Name on the map or coordinates" onInput={(e) => setWhere(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter" && where.trim()) { e.preventDefault(); void s.findForDraft(where); } }} /><button type="button" disabled={!where.trim()} onClick={() => s.findForDraft(where)}>Find</button></div>
                  <p class="hint">Or tap the map, or <button type="button" class="link" onClick={() => s.placeDraft(s.mapCentre())}>use the map centre</button>.</p>
                </div>
              ) : (
                <p><b>{d.placeName}</b>{d.effect === "searched" && `, ${(d.cells.length / 100).toFixed(2)} km\u00b2`}, shown in blue on the map. <button type="button" class="link" onClick={() => { setWhere(""); s.draft.value = { ...d, source: [], cells: [] }; s.picking.value = "draft"; }}>Change place</button></p>
              )}
              {d.effect === "searched" && !d.tapped && coversPart(d.text) && <p class="problem">The message seems to cover only part of this place, but the blue area is all of it. The chance below is lowered for that. For one spot, choose Change place and tap it.</p>}
              {d.effect === "clue" && !d.tapped && d.cells.length > 6 && <p class="hint">The map will assume they passed somewhere along {d.placeName}. If you know the exact spot, choose Change place.</p>}
              <label class="field"><span>{d.effect === "searched" ? "Chance they would have seen the person" : "How sure is this clue"}: {Math.round(d.weight * 100)}%</span>
                <input type="range" min={10} max={95} step={5} value={d.weight * 100} onInput={(e) => (s.draft.value = { ...d, weight: +e.currentTarget.value / 100 })} />
              </label>
            </>
          )}
          <div class="row"><button type="button" class="primary" disabled={s.placeMissing.value || s.busy.value} onClick={() => s.applyDraft()}>{d.effect === "note" ? "Keep note" : d.effect === "found" ? "Record as found" : "Update the map"}</button><button type="button" onClick={() => s.cancelDraft()}>Discard</button></div>
        </div>
      )}
      {s.notice.value && <p class="notice" role="status">{s.notice.value}</p>}
      {s.log.value.length > 0 && (
        <ol class="log">
          {s.log.value.map((e) => <li key={e.id}><span>{clockAt(e.at, s.zone.value)} <b>{effects[e.effect]}</b>{e.placeName && `, ${e.placeName}`}<br />{e.text}</span><button type="button" class="link" aria-label={`Undo: ${e.text}`} onClick={() => s.undo(e.id)}>Undo</button></li>)}
        </ol>
      )}
    </section>
  );
}

export function SearchStep() {
  const r = s.result.value;
  const a = s.area.value;
  if (!r || !a) return null;
  const found = s.log.value.some((e) => e.effect === "found");
  const half = areaFor(r.homeward, 0.5);
  const halfRings = areaFor(r.rings, 0.5);
  const rings = s.view.value === "rings";
  const clued = s.log.value.some((e) => e.effect === "clue");
  const km2 = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)} km\u00b2`;
  return (
    <div class="stack">
      {UNTESTED.has(s.report.value.category) && <p class="notice">This map is not tested for this group. Distances are published ones. Which ground is likelier was learned mostly from hikers.</p>}
      {found && <p class="notice good pinned" role="status"><b>Person found.</b> Recall all teams and keep the handover for the record.</p>}
      <div>
        <h1 tabIndex={-1}>{km2(rings ? halfRings : half)} to search first</h1>
        <p class="lead">There is about an even chance that they are inside it. {clued ? "A clue farther out can widen the area, because the ground around it now counts more. Rings cannot use clues, so they no longer compare." : rings ? `Homeward needs ${km2(half)}. The teams below follow the Homeward map.` : `Distance rings need ${km2(halfRings)}.`}</p>
        <p class="legend"><i class="glow" /> brighter is more likely <i class="dark" /> already searched{rings && <> <i class="ring" /> 25, 50, 75 and 95% found within {r.quantiles.join(", ")} km</>}</p>
        <button type="button" class="link" onClick={() => s.editReport()}>Edit report or move the point</button>
      </div>
      <div class="segmented" role="radiogroup" aria-label="Map shown">
        {(["homeward", "rings"] as const).map((v) => <label key={v}><input type="radio" name="view" checked={s.view.value === v} onChange={() => { s.view.value = v; s.show(); }} /><span>{v === "homeward" ? "Homeward" : "Distance rings"}</span></label>)}
      </div>
      <label class="field"><span>Terrain</span>
        <select value={s.setting.value} onChange={(e) => { s.setting.value = e.currentTarget.value as Setting; void s.refresh(); }}>
          <option value="mountain">Hills or mountains</option><option value="flat">Flat country</option><option value="dry">Dry country or desert</option><option value="urban">Town or city</option>
        </select>
        <span class="hint">Chosen from the map. Change it if it is wrong.</span>
      </label>
      {s.hoursMissing.value !== null && <label class="check"><input type="checkbox" checked={s.useTime.value} onChange={(e) => { s.useTime.value = e.currentTarget.checked; void s.refresh(); }} /> Only show ground they could have reached in {s.hoursMissing.value.toFixed(1)} h</label>}
      {a.onWater && <p class="problem">The last seen point is on water. Move it to the shore for a useful map. <button type="button" class="link" onClick={() => s.editReport()}>Move it</button></p>}
      {a.wayShare < 0.01 && <p class="problem">Almost no roads or trails are mapped here, so this map is less certain.</p>}
      {a.missingTiles > 0 && <p class="problem">{a.missingTiles} map tiles did not load. Parts of this map ignore local terrain. <button type="button" class="link" onClick={() => s.begin()}>Load again</button></p>}
      {s.log.value.filter((e) => e.effect === "clue").length > CLUE_LIMIT && <p class="problem">Only the {CLUE_LIMIT} newest clues shape the map. Undo the ones that no longer matter.</p>}
      {!r.cluesFit && <p class="problem">No modelled walk passes all of these clues, so at least one is probably wrong or misplaced. The map weighs each possibility.</p>}
      {s.log.value.some((e) => e.effect === "searched") && <p>Before these searches there was a <b>{percent(r.cleared)}</b> chance they would have found the person.</p>}
      {!s.plan.value.some((a) => a.segment.id === s.chosen.value) && <WhyHere />}
      <Teams />
      <Field />
      <p class="hint" role="status">{s.savedApp.value && s.savedArea.value ? "This area is saved on this device. It works without a connection." : "Not saved for offline use yet."}</p>
      <p class="hint">Distances: published statistics for {r.borrowed ? "the closest documented group" : "this group"} (half found within {r.quantiles[1]} km). Low probability never means nobody is there.</p>
      <button type="button" class="link" onClick={() => s.restart()}>Start a new search</button>
    </div>
  );
}
