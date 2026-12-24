import type { LngLat } from "../engine/grid";
import { toLngLat, wrapLng } from "../engine/grid";
import { sweepRoute } from "../engine/search";
import { clockAt, stampAt } from "../engine/zone";
import { hoursMissing, log, plan, point, report, result, setting, teams, useTime, zone } from "./store";

/** Groups with next to no cases in the test. */
export const UNTESTED = new Set(["dementia", "autism", "hunter", "despondent"]);

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export const formatPoint = (p: LngLat) => `${p.lat.toFixed(5)}, ${wrapLng(p.lng).toFixed(5)}`;

export function download(name: string, type: string, body: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One GPX track per team, readable by phones and handheld GPS units. */
export function gpx(only?: number): string {
  const tracks = plan.value.filter((a) => only === undefined || a.team === only).map((a) => {
    const points = sweepRoute(a.segment, point.value!).map((p) => `<trkpt lat="${p.lat.toFixed(6)}" lon="${wrapLng(p.lng).toFixed(6)}"/>`).join("");
    return `<trk><name>Team ${a.team + 1}</name><desc>${(a.segment.cells.length / 100).toFixed(2)} km2, chance of detection ${Math.round(a.pod * 100)}%</desc><trkseg>${points}</trkseg></trk>`;
  });
  const p = point.value!;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Homeward" xmlns="http://www.topografix.com/GPX/1/1"><wpt lat="${p.lat}" lon="${p.lng}"><name>Last seen</name></wpt>${tracks.join("")}</gpx>\n`;
}

/** A printable first plan for the incoming search manager. */
export function briefing(): string {
  const r = report.value, p = point.value!, t = teams.value, res = result.value!;
  const row = (k: string, v: string) => (v ? `<tr><th>${k}</th><td>${escape(v)}</td></tr>` : "");
  const list = plan.value.map((a) => `<tr><td>Team ${a.team + 1}</td><td>${formatPoint(toLngLat(p, a.segment.row, a.segment.col))}</td><td>${(a.segment.cells.length / 100).toFixed(2)} km\u00b2</td><td>${Math.round(a.travel * 60)} min</td><td>${Math.round(a.segment.p * 1000) / 10}%</td><td>${Math.round(a.pod * 100)}%</td></tr>`).join("");
  const notes = log.value.map((e) => `<li>${clockAt(e.at, zone.value)} <b>${e.effect}</b>${e.placeName ? `, ${escape(e.placeName)}` : ""}: ${escape(e.text)}</li>`).join("");
  return `<!doctype html><meta charset="utf-8"><title>Search handover</title><style>body{font:15px/1.45 system-ui;max-width:760px;margin:32px auto;padding:0 16px;color:#13211f}h1{font-size:24px}h2{font-size:17px;margin-top:28px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #b9c4c1;padding:6px 8px;text-align:left;vertical-align:top}th{background:#eef2f1}</style>
<h1>Search handover</h1><p>Prepared ${stampAt(new Date(), zone.value)} with Homeward. Decision support only. Low probability never means nobody is there.</p>
<h2>Missing person</h2><table>${row("Report", r.text)}${row("Behaviour group", r.category)}${row("Terrain", { mountain: "hills or mountains", flat: "flat country", dry: "dry country or desert", urban: "town or city" }[setting.value])}${row("Age", r.age === null ? "" : String(r.age))}${row("Last seen", r.lastSeen ? stampAt(r.lastSeen, zone.value) : "not known")}${row("Last seen at", `${r.place ? `${r.place}, ` : ""}${formatPoint(p)}`)}${row("Clothing and items", r.clothing)}${row("Condition", r.condition)}${row("Heading or destination", r.heading ? `${r.heading} (as reported, not used in the map)` : "")}</table>
<h2>First assignments</h2><p>${t.people} people per team, ${t.hours} hours, ${t.night ? "night" : "daylight"}.</p><table><tr><th>Team</th><th>Centre of area</th><th>Size</th><th>Walk in</th><th>Chance person is there</th><th>Chance to detect if there</th></tr>${list}</table>
<h2>Field log</h2>${notes ? `<ol>${notes}</ol>` : "<p>No field reports yet.</p>"}
<h2>Assumptions</h2><p>${UNTESTED.has(r.category) ? "<b>The map is not tested for this group.</b> " : ""}Distances follow published statistics (25/50/75/95 %: ${res.quantiles.join(", ")} km${res.borrowed ? ", borrowed from the closest documented group" : ""}).${useTime.value && hoursMissing.value !== null ? ` Missing for ${hoursMissing.value.toFixed(1)} hours.` : ""} Terrain preferences were learned from 100 past searches in Arizona, just over half of them for hikers.</p>`;
}
