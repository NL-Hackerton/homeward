"""Build one 256 x 256 grid of 100 m cells around every planning point.

The layers come from the same public tiles the web app reads at run time (OpenFreeMap vector tiles,
AWS terrain tiles), so the model is trained on exactly what it will see in the browser.
"""
import csv, gzip, io, math, os, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ROOT, "lib"))
import numpy as np
import requests
from PIL import Image, ImageDraw
import mapbox_vector_tile as mvt

N, CELL, SS = 256, 100.0, 4
CACHE, OUT = os.path.join(ROOT, "cache"), os.path.join(ROOT, "grids")
UA = {"User-Agent": "lost-person-search-research/0.1 (student project)"}
PLANET = "https://tiles.openfreemap.org/planet/20261220_080001_pt/{z}/{x}/{y}.pbf"
DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
ROAD = {"motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "busway", "raceway"}
LOCAL = threading.local()
LINES, AREAS = ("road", "trail", "stream", "rail"), ("water", "wood", "rock", "wet", "built")


def get(url, name):
    path = os.path.join(CACHE, name)
    if os.path.exists(path):
        return open(path, "rb").read()
    if not hasattr(LOCAL, "s"):
        LOCAL.s = requests.Session(); LOCAL.s.headers.update(UA)
    for k in range(6):
        try:
            r = LOCAL.s.get(url, timeout=40)
            if r.status_code in (204, 404): b = b""; break
            r.raise_for_status(); b = r.content; break
        except requests.RequestException:
            time.sleep(2 * (k + 1))
    else:
        raise RuntimeError(url)
    with open(path + ".part", "wb") as f: f.write(b)
    os.replace(path + ".part", path)
    return b


def span(lat0, lon0, z):
    """Tile range that covers the map, and the function from tile coordinates to 25 m pixels."""
    half = N * CELL / 2; kx = 111320.0 * math.cos(math.radians(lat0)); n = 2 ** z
    tx = lambda lon: (lon + 180) / 360 * n
    ty = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    x0, x1 = int(tx(lon0 - half / kx)), int(tx(lon0 + half / kx))
    y0, y1 = int(ty(lat0 + half / 110574.0)), int(ty(lat0 - half / 110574.0))
    def px(x, y):
        lon = x / n * 360 - 180; lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y / n))))
        return ((lon - lon0) * kx + half) / CELL * SS, (half - (lat - lat0) * 110574.0) / CELL * SS
    return [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)], px


def elevation(lat0, lon0, pool, z=12):
    half = N * CELL / 2; kx = 111320.0 * math.cos(math.radians(lat0)); n = 256 * 2 ** z
    lat = lat0 + (half - (np.arange(N) + .5) * CELL) / 110574.0; lon = lon0 + (-half + (np.arange(N) + .5) * CELL) / kx
    px = (lon + 180) / 360 * n; py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    x0, x1, y0, y1 = int(px[0] - 1) // 256, int(px[-1] + 1) // 256, int(py[0] - 1) // 256, int(py[-1] + 1) // 256
    m = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    t = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]
    for (x, y), b in zip(t, pool.map(lambda q: get(DEM.format(z=z, x=q[0], y=q[1]), f"dem_{z}_{q[0]}_{q[1]}.png"), t)):
        a = np.asarray(Image.open(io.BytesIO(b)).convert("RGB")).astype(np.float32)
        m[(y - y0) * 256:(y - y0 + 1) * 256, (x - x0) * 256:(x - x0 + 1) * 256] = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    gx, gy = px - x0 * 256 - .5, py - y0 * 256 - .5
    ix, iy = gx.astype(int), gy.astype(int); fx, fy = (gx - ix)[None], (gy - iy)[:, None]
    return (m[np.ix_(iy, ix)] * (1 - fx) * (1 - fy) + m[np.ix_(iy, ix + 1)] * fx * (1 - fy) + m[np.ix_(iy + 1, ix)] * (1 - fx) * fy + m[np.ix_(iy + 1, ix + 1)] * fx * fy).astype(np.float32)


def kind(layer, p):
    c, s = p.get("class"), p.get("subclass")
    if layer == "transportation":
        if p.get("brunnel") == "tunnel": return None
        return "road" if c in ROAD else "trail" if c in ("path", "track") else "rail" if c == "rail" else None
    if layer == "waterway": return "stream"
    if layer == "water": return "water"
    if layer == "landcover": return {"wood": "wood", "rock": "rock", "wetland": "wet"}.get(c)
    if layer == "landuse": return "built" if c in ("residential", "suburb", "neighbourhood", "commercial", "retail", "industrial") else None


def layers(lat0, lon0, pool, z=14):
    size = N * SS; im = {k: Image.new("L", (size, size)) for k in LINES + AREAS}; dr = {k: ImageDraw.Draw(v) for k, v in im.items()}
    tiles, px = span(lat0, lon0, z)
    for (tx, ty), b in zip(tiles, pool.map(lambda q: get(PLANET.format(z=z, x=q[0], y=q[1]), f"v_{z}_{q[0]}_{q[1]}.pbf"), tiles)):
        if not b: continue
        if b[:2] == b"\x1f\x8b": b = gzip.decompress(b)
        for name, L in mvt.decode(b, default_options={"y_coord_down": True}).items():
            if name not in ("transportation", "waterway", "water", "landcover", "landuse"): continue
            e = L["extent"]
            for f in L["features"]:
                k = kind(name, f["properties"]); g = f["geometry"]
                if not k or "Point" in g["type"]: continue
                parts = g["coordinates"] if g["type"].startswith("Multi") else [g["coordinates"]]
                for p in parts:
                    rings = p if "Polygon" in g["type"] else [p]
                    for i, r in enumerate(rings):
                        a = np.asarray(r, float)
                        if len(a) < 2: continue
                        x, y = px(tx + a[:, 0] / e, ty + a[:, 1] / e); q = list(zip(x.tolist(), y.tolist()))
                        if "Polygon" in g["type"]:
                            if len(q) > 2: dr[k].polygon(q, fill=0 if i else 1)
                        else: dr[k].line(q, fill=1)
    out = {}
    for k, v in im.items():
        a = np.asarray(v).reshape(N, SS, N, SS).astype(np.float32)
        out[k] = a.max((1, 3)) if k in LINES else a.mean((1, 3))
    return out, len(tiles)


def main():
    os.makedirs(CACHE, exist_ok=True); os.makedirs(OUT, exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        for r in csv.DictReader(open(os.path.join(ROOT, "data/all.csv"))):
            path = os.path.join(OUT, f"{int(r['id']):03d}.npz")
            if os.path.exists(path): continue
            la, lo, fa, fo = (float(r[k]) for k in ("ipp_lat", "ipp_lon", "find_lat", "find_lon")); t = time.time()
            lay, nt = layers(la, lo, pool)
            find = np.array([(fo - lo) * 111320.0 * math.cos(math.radians(la)), (fa - la) * 110574.0], np.float32)
            np.savez_compressed(path, dem=elevation(la, lo, pool), find=find, ipp=np.array([la, lo]), set=r["set"], cat=r["category"], **lay)
            print(r["id"], r["set"], nt, {k: round(float(v.mean()), 3) for k, v in lay.items()}, f"{time.time()-t:.0f}s", flush=True)


if __name__ == "__main__":
    main()
