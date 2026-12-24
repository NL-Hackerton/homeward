import "@fontsource/barlow/latin-400.css";
import "@fontsource/barlow/latin-500.css";
import "@fontsource/barlow/latin-600.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./ui/style.css";
import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { About } from "./ui/About";
import { Loading, ReportStep, SearchStep } from "./ui/Panel";
import { Practice } from "./ui/Practice";
import * as s from "./ui/store";

function Timeline() {
  const r = s.result.value;
  if (!r || s.phase.value !== "search" || s.view.value !== "homeward") return null;
  const { step, playing } = s.clock.value;
  const steps = r.walkers.steps;
  return (
    <div class="timeline">
      <button type="button" onClick={() => (s.clock.value = { step: step >= steps ? 0 : step, playing: !playing })}>{playing ? "Pause" : step >= steps ? "Replay" : "Play"}</button>
      <input type="range" min={0} max={steps} step={0.1} value={step} aria-label="Distance walked" aria-valuetext={`${(step * 0.115).toFixed(1)} km walked`} onInput={(e) => (s.clock.value = { step: +e.currentTarget.value, playing: false })} />
      <output>{(step * 0.115).toFixed(1)} km walked</output>
    </div>
  );
}

function App() {
  const map = useRef<HTMLDivElement>(null);
  const [about, setAbout] = useState(false);
  useEffect(() => {
    s.start(map.current!).catch((e) => (s.error.value = e instanceof Error ? e.message : String(e)));
  }, []);
  const phase = s.phase.value;
  const panel = useRef<HTMLElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) {
      panel.current!.scrollTop = 0;
      panel.current!.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    }
    opened.current = true;
  }, [phase]);
  return (
    <>
      <main data-phase={phase}>
        <aside aria-label="Search plan" ref={panel}>
          <div class="brand">
            <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 26 11 13l5 7 4-5 10 11Z" /><circle cx="16" cy="20" r="3.4" /></svg>
            <strong>Homeward</strong>
            <button type="button" class="link" onClick={() => setAbout(true)}>About and data</button>
          </div>
          {s.error.value && <p class="problem pinned" role="alert">{s.error.value} <button type="button" class="link" onClick={() => (s.error.value = null)}>Dismiss</button></p>}
          {phase === "report" && <ReportStep />}
          {phase === "loading" && <Loading />}
          {phase === "search" && <SearchStep />}
          {s.practising.value && <Practice />}
        </aside>
        <div class="stage">
          <div ref={map} class="map" role="region" aria-label="Search map" />
          {!s.online.value && <p class="offline" role="status">Offline. Saved areas keep working.</p>}
          {(s.picking.value === "draft" || phase === "practice") && <span class="cross" aria-hidden="true" />}
          {s.picking.value === "draft" && <p class="prompt" role="status">Tap the place this message is about</p>}
          {s.busy.value && phase === "search" && <p class="prompt quiet" role="status">Updating the map…</p>}
          <Timeline />
        </div>
      </main>
      {about && <About close={() => setAbout(false)} />}
    </>
  );
}

render(<App />, document.getElementById("app")!);
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  const updating = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // a newer version has just replaced the stored one; switch to it unless someone is already working
    if (updating && s.phase.value === "report" && !s.point.value && !s.report.value.text) location.reload();
  });
  void navigator.serviceWorker.register("./sw.js").then(async () => {
    await navigator.serviceWorker.ready;
    s.savedApp.value = true;
  });
}
