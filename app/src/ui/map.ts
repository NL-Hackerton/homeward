/** The map: night terrain, probability overlay, walkers, segments and markers. */
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibre, type StyleSpecification } from "maplibre-gl";
import { type Grid, HALF, LAT_SCALE, type LngLat, lngScale, N, toLngLat } from "../engine/grid";
import type { Assignment, Segment } from "../engine/search";
import type { Result } from "../engine/worker";

maplibregl.setWorkerUrl(workerUrl);

export const EXAGGERATION = 1.35;
export const TEAM_COLOURS = ["#7fd1ff", "#b7f07a", "#ff9ecb", "#d3b8ff", "#ffe27a", "#7ff0d2", "#ffb48a", "#c7d0ff"];
const OFM = "https://tiles.openfreemap.org";

const style: StyleSpecification = {
  version: 8,
  glyphs: `${OFM}/fonts/{fontstack}/{range}.pbf`,
  sources: {
    map: { type: "vector", url: `${OFM}/planet` },
    dem: {
      type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 12,
      attribution: '<a target="_blank" rel="noopener" href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>',
    },
    shade: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 12 },
  },
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#1c2b2b" } },
    { id: "wood", type: "fill", source: "map", "source-layer": "landcover", filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": "#1a3a2f", "fill-opacity": 0.75 } },
    { id: "ice", type: "fill", source: "map", "source-layer": "landcover", filter: ["==", ["get", "class"], "ice"], paint: { "fill-color": "#8fa9b0", "fill-opacity": 0.5 } },
    { id: "built", type: "fill", source: "map", "source-layer": "landuse", filter: ["in", ["get", "class"], ["literal", ["residential", "suburb", "neighbourhood", "commercial", "retail", "industrial"]]], paint: { "fill-color": "#33403f", "fill-opacity": 0.6 } },
    { id: "shade", type: "hillshade", source: "shade", paint: { "hillshade-exaggeration": 0.55, "hillshade-shadow-color": "#050d10", "hillshade-highlight-color": "#6f8f8c", "hillshade-accent-color": "#0c1718", "hillshade-illumination-direction": 315 } },
    { id: "water", type: "fill", source: "map", "source-layer": "water", paint: { "fill-color": "#0d3142" } },
    { id: "stream", type: "line", source: "map", "source-layer": "waterway", paint: { "line-color": "#3d8ea6", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.4, 15, 2] } },
    { id: "road", type: "line", source: "map", "source-layer": "transportation", filter: ["!", ["in", ["get", "class"], ["literal", ["path", "track", "rail", "ferry", "transit"]]]], paint: { "line-color": "#8b9a98", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.3, 12, 0.9, 16, 5] } },
    { id: "trail", type: "line", source: "map", "source-layer": "transportation", filter: ["in", ["get", "class"], ["literal", ["path", "track"]]], paint: { "line-color": "#d8c79a", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 0.4, 16, 2], "line-dasharray": [3, 1.6] } },
    { id: "buildings", type: "fill-extrusion", source: "map", "source-layer": "building", minzoom: 14, paint: { "fill-extrusion-color": "#4b5a58", "fill-extrusion-height": ["coalesce", ["get", "render_height"], 5], "fill-extrusion-opacity": 0.7 } },
    { id: "way-name", type: "symbol", source: "map", "source-layer": "transportation_name", minzoom: 12.5, layout: { "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]], "text-font": ["Noto Sans Regular"], "text-size": 11, "symbol-placement": "line" }, paint: { "text-color": "#d9e0dd", "text-halo-color": "#101a1a", "text-halo-width": 1.2 } },
    { id: "peak", type: "symbol", source: "map", "source-layer": "mountain_peak", minzoom: 10.5, layout: { "text-field": ["concat", "\u25b2 ", ["coalesce", ["get", "name:latin"], ["get", "name"], ""]], "text-font": ["Noto Sans Regular"], "text-size": 11 }, paint: { "text-color": "#c9d6d2", "text-halo-color": "#101a1a", "text-halo-width": 1.2 } },
    { id: "place", type: "symbol", source: "map", "source-layer": "place", layout: { "text-field": ["coalesce", ["get", "name:latin"], ["get", "name"]], "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 3, 11, 12, 14] }, paint: { "text-color": "#eef3f1", "text-halo-color": "#101a1a", "text-halo-width": 1.4 } },
  ],
};

/** Lantern ramp: transparent, ember, amber, near white. Lightness rises with probability, so it reads without colour vision. */
const RAMP = [[150, 52, 18, 0], [176, 62, 18, 90], [226, 96, 24, 150], [255, 150, 48, 195], [255, 206, 128, 220], [255, 246, 226, 238]];

function paint(map: Float32Array, cut: number): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(N, N);
  let top = 0;
  const sorted = Float32Array.from(map).sort();
  top = sorted[Math.floor(N * N * 0.9995)];
  for (let i = 0; i < N * N; i++) {
    if (map[i] <= cut) continue;
    const v = Math.min(1, Math.sqrt(map[i] / top)) * (RAMP.length - 1);
    const a = Math.min(RAMP.length - 2, Math.floor(v));
    for (let k = 0; k < 4; k++) image.data[i * 4 + k] = RAMP[a][k] + (RAMP[a + 1][k] - RAMP[a][k]) * (v - a);
  }
  ctx.putImageData(image, 0, 0);
  const big = document.createElement("canvas");
  big.width = big.height = N * 4;
  const b = big.getContext("2d")!;
  b.imageSmoothingQuality = "high";
  b.drawImage(canvas, 0, 0, N * 4, N * 4);
  return big.toDataURL("image/png");
}

/** Glowing points on the terrain, one per modelled walker. */
class Walkers implements CustomLayerInterface {
  id = "walkers";
  type = "custom" as const;
  renderingMode = "3d" as const;
  /** Position along the walk, in steps. */
  step = 0;
  opacity = 0;
  private map!: MapLibre;
  private program!: WebGLProgram;
  private buffer!: WebGLBuffer;
  private data: { path: Float32Array; stop: Uint16Array; count: number; steps: number } | null = null;
  private mercator: Float32Array | null = null;
  private frame = new Float32Array(0);

  onAdd(map: MapLibre, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    const compile = (kind: number, source: string) => {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    this.program = gl.createProgram()!;
    gl.attachShader(this.program, compile(gl.VERTEX_SHADER, "uniform mat4 m; uniform float s; attribute vec4 p; varying float moving; void main(){ gl_Position = m * vec4(p.xyz, 1.0); gl_PointSize = s * (p.w > 0.5 ? 1.15 : 0.9); moving = p.w; }"));
    gl.attachShader(this.program, compile(gl.FRAGMENT_SHADER, "precision mediump float; uniform float o; varying float moving; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); vec3 c = mix(vec3(1.0, 0.62, 0.24), vec3(1.0, 0.95, 0.82), moving); gl_FragColor = vec4(c, 1.0) * a * o; }"));
    gl.linkProgram(this.program);
    this.buffer = gl.createBuffer()!;
  }

  /** Converts every walk to mercator coordinates with terrain height once, so a frame only interpolates. */
  load(walkers: Result["walkers"], origin: LngLat, dem: (row: number, col: number) => number) {
    this.data = walkers;
    const { path, count, steps } = walkers;
    const out = new Float32Array(count * (steps + 1) * 3);
    const unit = maplibregl.MercatorCoordinate.fromLngLat(origin, 0).meterInMercatorCoordinateUnits();
    for (let i = 0; i < count * (steps + 1); i++) {
      const row = path[i * 2], col = path[i * 2 + 1];
      const p = toLngLat(origin, row, col);
      out[i * 3] = (p.lng + 180) / 360;
      out[i * 3 + 1] = (1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) / 2;
      out[i * 3 + 2] = (dem(row, col) * EXAGGERATION + 14) * unit;
    }
    this.mercator = out;
    this.frame = new Float32Array(count * 4);
    this.map.triggerRepaint();
  }

  clear() {
    this.data = this.mercator = null;
    this.map.triggerRepaint();
  }

  render(gl: WebGLRenderingContext | WebGL2RenderingContext, input: CustomRenderMethodInput) {
    if (!this.data || !this.mercator || this.opacity <= 0) return;
    const { count, steps, stop } = this.data;
    const t = Math.min(steps, Math.max(0, this.step));
    const a = Math.min(steps, Math.floor(t));
    const f = t - a;
    for (let n = 0; n < count; n++) {
      const from = (n * (steps + 1) + a) * 3;
      const to = (n * (steps + 1) + Math.min(steps, a + 1)) * 3;
      for (let k = 0; k < 3; k++) this.frame[n * 4 + k] = this.mercator[from + k] * (1 - f) + this.mercator[to + k] * f;
      this.frame[n * 4 + 3] = t < stop[n] ? 1 : 0;
    }
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.program, "m"), false, input.defaultProjectionData.mainMatrix as Float32Array);
    gl.uniform1f(gl.getUniformLocation(this.program, "s"), Math.max(2.4, Math.min(9, (this.map.getZoom() - 9) * 1.5)) * devicePixelRatio);
    gl.uniform1f(gl.getUniformLocation(this.program, "o"), this.opacity);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.frame, gl.DYNAMIC_DRAW);
    const at = gl.getAttribLocation(this.program, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.depthMask(true);
  }
}

/** Outline of a set of cells as line segments along their outer edges. */
function outline(origin: LngLat, cells: ArrayLike<number>): GeoJSON.MultiLineString {
  const inside = new Set(Array.from(cells));
  const lines: number[][][] = [];
  const corner = (r: number, c: number) => {
    const p = toLngLat(origin, r - 0.5, c - 0.5);
    return [p.lng, p.lat];
  };
  for (const i of inside) {
    const r = (i / N) | 0, c = i % N;
    if (!inside.has(i - N)) lines.push([corner(r, c), corner(r, c + 1)]);
    if (!inside.has(i + N)) lines.push([corner(r + 1, c), corner(r + 1, c + 1)]);
    if (!inside.has(i - 1)) lines.push([corner(r, c), corner(r + 1, c)]);
    if (!inside.has(i + 1)) lines.push([corner(r, c + 1), corner(r + 1, c + 1)]);
  }
  return { type: "MultiLineString", coordinates: lines };
}

function area(origin: LngLat, cells: ArrayLike<number>): GeoJSON.MultiPolygon {
  return {
    type: "MultiPolygon",
    coordinates: Array.from(cells, (i) => {
      const r = (i / N) | 0, c = i % N;
      return [[[r - 0.5, c - 0.5], [r - 0.5, c + 0.5], [r + 0.5, c + 0.5], [r + 0.5, c - 0.5], [r - 0.5, c - 0.5]].map(([a, b]) => {
        const p = toLngLat(origin, a, b);
        return [p.lng, p.lat];
      })];
    }),
  };
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const collect = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });

export class SearchMap {
  readonly map: MapLibre;
  readonly walkers = new Walkers();
  readonly ready: Promise<void>;
  onTap: (p: LngLat) => void = () => {};
  private markers = new Map<string, maplibregl.Marker>();
  private origin: LngLat = { lng: 0, lat: 0 };

  constructor(container: HTMLElement) {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.ready = promise;
    this.map = new maplibregl.Map({ container, style, center: [-74.2, 44.1], zoom: 2.2, pitch: 0, maxPitch: 75, attributionControl: { compact: true }, canvasContextAttributes: { antialias: true } });
    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    this.map.addControl(new maplibregl.ScaleControl({ maxWidth: 120 }), "top-left");
    this.map.on("click", (e) => this.onTap({ lng: e.lngLat.lng, lat: e.lngLat.lat }));
    this.map.on("load", () => {
      const m = this.map;
      m.setTerrain({ source: "dem", exaggeration: EXAGGERATION });
      m.setSky({ "sky-color": "#0b1416", "horizon-color": "#2a3f42", "fog-color": "#16211f", "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.85 });
      for (const id of ["searched", "draft", "team", "focus", "rings", "route"]) m.addSource(id, { type: "geojson", data: EMPTY });
      m.addLayer({ id: "searched-fill", type: "fill", source: "searched", paint: { "fill-color": "#0a1113", "fill-opacity": 0.5 } }, "way-name");
      m.addLayer({ id: "draft-fill", type: "fill", source: "draft", paint: { "fill-color": "#7fd1ff", "fill-opacity": 0.55 } }, "way-name");
      m.addLayer({ id: "rings-line", type: "line", source: "rings", paint: { "line-color": "#f4f7f6", "line-opacity": 0.75, "line-width": 1.4, "line-dasharray": [2, 2] } }, "way-name");
      m.addLayer({ id: "team-line", type: "line", source: "team", layout: { "line-cap": "round" }, paint: { "line-color": ["get", "colour"], "line-width": 2.6 } }, "way-name");
      m.addLayer({ id: "route-line", type: "line", source: "route", layout: { "line-join": "round" }, paint: { "line-color": ["get", "colour"], "line-width": 1.3, "line-opacity": 0.8 } }, "way-name");
      m.addLayer({ id: "focus-casing", type: "line", source: "focus", layout: { "line-cap": "round" }, paint: { "line-color": "#0a1113", "line-width": 7 } }, "way-name");
      m.addLayer({ id: "focus-line", type: "line", source: "focus", layout: { "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 3.4 } }, "way-name");
      m.addLayer(this.walkers);
      resolve();
    });
  }

  private set(id: string, data: GeoJSON.FeatureCollection) {
    (this.map.getSource(id) as maplibregl.GeoJSONSource).setData(data);
  }

  setOrigin(origin: LngLat) {
    this.origin = origin;
    this.pin("origin", origin, "pin pin-origin", "Last seen");
  }

  flyTo(p: LngLat, zoom = 12.4, pitch = 58) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.map.flyTo({ center: [p.lng, p.lat], zoom, pitch, bearing: -18, duration: still ? 0 : 3200, essential: false });
  }

  /** Folds the data credits behind their button, so they do not cover the playback bar on a phone. */
  foldCredits() {
    const el = this.map.getContainer().querySelector(".maplibregl-ctrl-attrib");
    el?.classList.remove("maplibregl-compact-show");
    el?.removeAttribute("open");
  }

  pin(id: string, p: LngLat | null, className: string, label: string, colour?: string) {
    this.markers.get(id)?.remove();
    this.markers.delete(id);
    if (!p) return;
    const el = document.createElement("div");
    el.className = className;
    el.textContent = label;
    if (colour) {
      el.style.background = colour;
      el.setAttribute("aria-label", `Team ${label}`);
    }
    this.markers.set(id, new maplibregl.Marker({ element: el, anchor: colour ? "center" : "bottom", offset: colour ? [0, 0] : [0, -46], subpixelPositioning: true }).setLngLat([p.lng, p.lat]).addTo(this.map));
  }

  unpin(prefix: string) {
    for (const [id, marker] of this.markers) if (id.startsWith(prefix)) {
      marker.remove();
      this.markers.delete(id);
    }
  }

  showProbability(map: Float32Array | null) {
    const m = this.map;
    if (!map) {
      if (m.getLayer("chance")) m.removeLayer("chance");
      if (m.getSource("chance")) m.removeSource("chance");
      return;
    }
    const dx = HALF / lngScale(this.origin.lat), dy = HALF / LAT_SCALE, { lng, lat } = this.origin;
    const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [[lng - dx, lat + dy], [lng + dx, lat + dy], [lng + dx, lat - dy], [lng - dx, lat - dy]];
    const url = paint(map, 0);
    const source = m.getSource("chance") as maplibregl.ImageSource | undefined;
    if (source) source.updateImage({ url, coordinates });
    else {
      m.addSource("chance", { type: "image", url, coordinates });
      m.addLayer({ id: "chance", type: "raster", source: "chance", paint: { "raster-opacity": 0.85, "raster-fade-duration": 250 } }, "stream");
    }
  }

  showRings(km: readonly number[] | null) {
    this.set("rings", collect((km ?? []).map((k) => {
      const ring = Array.from({ length: 97 }, (_, i) => {
        const a = (i / 96) * 2 * Math.PI;
        return [this.origin.lng + (Math.cos(a) * k * 1000) / lngScale(this.origin.lat), this.origin.lat + (Math.sin(a) * k * 1000) / LAT_SCALE];
      });
      return { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring } };
    })));
  }

  showSearched(cells: number[]) {
    this.set("searched", collect(cells.length ? [{ type: "Feature", properties: {}, geometry: area(this.origin, new Uint32Array(new Set(cells))) }] : []));
  }

  /** Ground an open message is about, shown before it changes the map. */
  showDraft(cells: number[]) {
    this.set("draft", collect(cells.length ? [{ type: "Feature", properties: {}, geometry: area(this.origin, cells) }] : []));
    if (cells.length) this.fit(cells);
  }

  fitTeams(list: Assignment[]) {
    if (list.length) this.fit([...list.flatMap((a) => Array.from(a.segment.cells)), (N / 2) * N + N / 2]);
  }

  private fit(cells: number[]) {
    const bounds = new maplibregl.LngLatBounds();
    for (const i of cells) {
      const p = toLngLat(this.origin, (i / N) | 0, i % N);
      bounds.extend([p.lng, p.lat]);
    }
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.map.fitBounds(bounds, { padding: { top: 80, bottom: 120, left: 60, right: 60 }, maxZoom: 13.2, pitch: this.map.getPitch(), bearing: this.map.getBearing(), duration: still ? 0 : 900 });
  }

  showTeams(list: Assignment[], routes: LngLat[][]) {
    this.unpin("team");
    this.set("team", collect(list.map((a) => ({ type: "Feature", properties: { colour: TEAM_COLOURS[a.team % TEAM_COLOURS.length] }, geometry: outline(this.origin, a.segment.cells) }))));
    this.set("route", collect(routes.map((r, i) => ({ type: "Feature", properties: { colour: TEAM_COLOURS[list[i].team % TEAM_COLOURS.length] }, geometry: { type: "LineString", coordinates: r.map((p) => [p.lng, p.lat]) } }))));
    for (const a of list) this.pin(`team${a.team}`, toLngLat(this.origin, a.segment.row, a.segment.col), "pin-team", `${a.team + 1}`, TEAM_COLOURS[a.team % TEAM_COLOURS.length]);
  }

  /** Practice squares of 1 km, given by their top-left cell. */
  showSquares(corners: number[]) {
    this.set("focus", collect(corners.map((c) => ({
      type: "Feature", properties: {},
      geometry: outline(this.origin, Array.from({ length: 100 }, (_, i) => c + Math.floor(i / 10) * N + (i % 10))),
    }))));
  }

  focus(segment: Segment | null) {
    this.set("focus", segment ? collect([{ type: "Feature", properties: {}, geometry: outline(this.origin, segment.cells) }]) : EMPTY);
    if (segment) {
      const p = toLngLat(this.origin, segment.row, segment.col);
      this.map.easeTo({ center: [p.lng, p.lat], duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700 });
    }
  }

  /** Terrain height at a cell from the engine's grid. */
  static heights(dem: Grid["dem"]) {
    return (row: number, col: number) => dem[Math.min(N - 1, Math.max(0, Math.round(row))) * N + Math.min(N - 1, Math.max(0, Math.round(col)))];
  }
}
