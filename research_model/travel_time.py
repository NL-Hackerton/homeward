"""A terrain baseline without learning, added after the main test: maps from walking time.

Walking time follows Tobler's hiking function, 0.6 times as fast off roads and trails; water is a barrier.
Two ways to turn time into a map are tried, each with one number fitted on the Arizona searches:
  rings   the published distances stay, and inside each ring ground reached sooner is likelier (time ** -a)
  reach   the published distances are read as walking effort: time times a speed v replaces the straight distance
The better one in Arizona is then scored on the test searches.
"""
import glob, json, os
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from evaluate import BIN, CELL, EDGE, N, PUBLISHED, ROOT, block, on_rings, radial, score

DIRS = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]
INDEX = np.arange(N * N).reshape(N, N)


def hours(z):
    """Walking time in hours from the planning point to every cell."""
    dem, way, wet = z["dem"].astype(float), np.maximum(z["road"], z["trail"]) > 0.05, z["water"] > 0.5
    rows, cols, cost = [], [], []
    for r, c in DIRS:
        a = (slice(max(0, -r), N - max(0, r)), slice(max(0, -c), N - max(0, c))); b = (slice(max(0, r), N - max(0, -r)), slice(max(0, c), N - max(0, -c)))
        run = CELL * np.hypot(r, c); slope = (dem[b] - dem[a]) / run
        speed = 6000 * np.exp(-3.5 * np.abs(slope + 0.05)) * np.where(way[a] & way[b], 1, 0.6)
        t = run / np.maximum(speed, 50) * np.where(wet[b] & ~way[b], 20, 1)
        rows.append(INDEX[a].ravel()); cols.append(INDEX[b].ravel()); cost.append(t.ravel())
    g = coo_matrix((np.concatenate(cost), (np.concatenate(rows), np.concatenate(cols))), shape=(N * N, N * N)).tocsr()
    start = [INDEX[i, j] for i in (N // 2 - 1, N // 2) for j in (N // 2 - 1, N // 2)]
    return dijkstra(g, indices=start, min_only=True).reshape(N, N) + CELL / 12000


def rings(t, w, a):
    return on_rings(t ** -a, w)


def reach(t, w, v):
    density = w / np.maximum(np.bincount(BIN.ravel(), minlength=len(w)), 1)
    p = density[np.clip(np.digitize(t * v * 1000, EDGE) - 1, 0, len(w) - 1)] + 1e-9
    return p / p.sum()


items = []
for f in sorted(glob.glob(os.path.join(ROOT, "grids", "*.npz"))):
    z = np.load(f); items.append(dict(set=str(z["set"]), cat=str(z["cat"]), find=z["find"], ipp=z["ipp"], t=hours(z)))
w = {k: radial(quart=v) for k, v in PUBLISHED.items()}
mean = lambda way, x: np.mean([score(way(i["t"], w[i["set"]], x), i["find"])["ll"] for i in items if i["set"] == "arizona"])
tried = [(mean(way, x), way.__name__, x) for way, xs in ((rings, (0.5, 1, 2, 3, 4, 6)), (reach, (1.5, 2, 2.5, 3, 3.5, 4, 5))) for x in xs]
for l, n, x in tried: print(f"arizona {n:6s} {x:4} log-likelihood {l:.3f}")
best = max(tried); way = dict(rings=rings, reach=reach)[best[1]]; print("chosen in Arizona:", best[1:])
flat = np.ones((N, N)); rows = []
for i in items:
    if i["set"] == "arizona": continue
    a, b = score(way(i["t"], w[i["set"]], best[2]), i["find"]), score(on_rings(flat, w[i["set"]]), i["find"])
    rows.append(dict(set=i["set"], cluster=block(i), time=a, ring=b))
rs = np.random.RandomState(0); cl = np.array([r["cluster"] for r in rows]); u = np.unique(cl); d = np.array([r["time"]["ll"] - r["ring"]["ll"] for r in rows])
draws = [np.concatenate([np.flatnonzero(cl == c) for c in rs.choice(u, len(u))]) for _ in range(3000)]
v = {q: np.array([r["time"][q] for r in rows]) for q in ("R", "ll", "km2")}
out = dict(method=best[1], value=best[2], searches=len(rows), better_than_rings=int((d > 0).sum()), R=v["R"].mean(), log_likelihood=v["ll"].mean(), area_km2_median=float(np.median(v["km2"])), area_km2_mean=v["km2"].mean(),
           gain_over_rings=d.mean(), gain_interval_95=np.quantile([d[s].mean() for s in draws], [.025, .975]).tolist())
out = {k: round(float(x), 3) if isinstance(x, (float, np.floating)) else [round(y, 3) for y in x] if isinstance(x, list) else x for k, x in out.items()}
print(out); json.dump(out, open(os.path.join(ROOT, "results", "travel_time.json"), "w"), indent=1)
json.dump(rows, open(os.path.join(ROOT, "results", "travel_time_final.json"), "w"))  # not published, see .gitignore
