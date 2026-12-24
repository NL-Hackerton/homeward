"""Does terrain knowledge beat distance rings on real searches?

Training      100 Arizona incidents.
Model choice  5-fold cross-validation inside Arizona; folds never share terrain.
Final test    `--final` scores Yosemite and the north-east once with the chosen settings.

The ring baseline and the terrain models use the same distance distribution. A terrain model only decides
where on each ring a person is likely to be, so any gain comes from terrain and not from distances.
"""
import argparse, glob, json, math, os, time
import numpy as np
import torch
from walk import Walk, features

ROOT = os.path.dirname(os.path.abspath(__file__))
KEYS = ("dem", "road", "trail", "stream", "rail", "water", "wood", "rock", "wet", "built")
N, CELL = 256, 100.0
yy, xx = (N / 2 - np.arange(N) - .5) * CELL, (np.arange(N) + .5 - N / 2) * CELL
DIST = np.maximum(np.hypot(xx[None], yy[:, None]), 38.0)
EDGE = np.concatenate([[0], np.geomspace(150, 18200, 40)])
BIN = np.clip(np.digitize(DIST, EDGE) - 1, 0, len(EDGE) - 2)
# share of each distance ring that lies on the square map; rings beyond the map edge are only partly on it
INSIDE = np.minimum(1, np.bincount(BIN.ravel(), minlength=len(EDGE) - 1) * CELL ** 2 / (math.pi * np.diff(EDGE ** 2)))
# 25/50/75/95 % distances in km, hikers (Koester 2008 as printed in Sava et al. 2015, table 1)
PUBLISHED = {"arizona": (1.0, 2.0, 4.0, 11.9), "yosemite": (0.7, 1.9, 3.6, 11.3), "northeast": (0.7, 1.9, 3.6, 11.3)}


def load(sets, dev):
    items = []
    for p in sorted(glob.glob(os.path.join(ROOT, "grids", "*.npz"))):
        z = np.load(p)
        if str(z["set"]) not in sets: continue
        items.append(dict(id=int(os.path.basename(p)[:3]), set=str(z["set"]), cat=str(z["cat"]), find=z["find"], ipp=z["ipp"], g={k: torch.tensor(z[k], device=dev)[None] for k in KEYS}))
    return items


def areas(items):
    """Groups incidents whose 25.6 km maps overlap, directly or through others."""
    n = len(items); par = list(range(n))
    def root(i):
        while par[i] != i: i = par[i]
        return i
    for i in range(n):
        for j in range(i):
            a, b = items[i]["ipp"], items[j]["ipp"]
            kx = 111.32 * math.cos(math.radians(min(abs(a[0]), abs(b[0]))))
            if abs(a[1] - b[1]) * kx < 25.7 and abs(a[0] - b[0]) * 110.574 < 25.7: par[root(i)] = root(j)
    return [root(i) for i in range(n)]


def folds(items, k):
    g = {}
    for i, r in enumerate(areas(items)): g.setdefault(r, []).append(i)
    out = [[] for _ in range(k)]
    for v in sorted(g.values(), key=lambda v: (-len(v), v[0])): min(out, key=len).extend(v)
    return out, len(g)


def block(item, km=5.0):
    """Fixed 5 km square that holds the planning point; the unit that is resampled for intervals."""
    la, lo = item["ipp"]; row = math.floor(la * 110.574 / km)
    return f"{item['set']}/{row}/{math.floor(lo * 111.32 * math.cos(math.radians((row + .5) * km / 110.574)) / km)}"


def cell(find):
    return int((N * CELL / 2 - find[1]) // CELL), int((find[0] + N * CELL / 2) // CELL)


def radial(quart=None, train=None):
    """Probability of each distance bin, from published quantiles or a lognormal fitted to training distances."""
    if quart:
        q = np.array(quart) * 1000; z = np.array([-.6745, 0, .6745, 1.6449]); sd, mu = np.polyfit(z, np.log(q), 1)
    else:
        l = np.log(np.maximum(train, DIST.min())); mu, sd = l.mean(), l.std(ddof=1)
    cdf = np.array([.5 * (1 + math.erf((math.log(max(e, 1)) - mu) / sd / math.sqrt(2))) for e in EDGE]); cdf[0] = 0
    w = (np.diff(cdf) + 1e-5) * INSIDE  # only the part of a ring that is on the map
    return w / w.sum()


def on_rings(p, w, uniform=0.1):
    """Keep the distance distribution w and let p choose the place inside each distance bin."""
    m = np.bincount(BIN.ravel(), p.ravel(), len(w)); c = np.bincount(BIN.ravel(), minlength=len(w))
    inside = np.where(m[BIN] > 1e-12, p / np.maximum(m[BIN], 1e-12), 1 / c[BIN])
    out = w[BIN] * ((1 - uniform) * inside + uniform / c[BIN])
    return out / out.sum()


def combine(a, b, w):
    """Geometric mean of two maps, put back on the distance distribution they share."""
    return on_rings(np.sqrt(a * b), w, uniform=0)


def score(p, find):
    if not np.isfinite(p).all(): raise ValueError("map contains non-finite values")
    r, c = cell(find); v = p[r, c]; n = (p > v).sum() + ((p == v).sum() - 1) / 2
    return dict(R=float(1 - 2 * n / p.size), km2=float(n * CELL ** 2 / 1e6), ll=float(np.log(max(v, 1e-12))))


class Static(torch.nn.Module):
    """Ablation: no walking, only which cells people tend to be found in."""
    def __init__(self, n):
        super().__init__(); self.b = torch.nn.Parameter(torch.zeros(n))
    def forward(self, mv, rest):
        return torch.softmax(torch.einsum("g,bgij->bij", self.b, rest).flatten(1), 1).view(rest.shape[0], N, N)


def train(items, idx, make, A, dev):
    torch.manual_seed(A.seed); m = make().to(dev); ref = {k: v.detach().clone() for k, v in m.named_parameters()}
    opt = torch.optim.Adam(m.parameters(), A.lr); rs = np.random.RandomState(A.seed); T = A.epochs * math.ceil(len(idx) / A.batch); t = 0
    tb = torch.tensor(BIN, device=dev)
    for ep in range(A.epochs):
        tot = 0; perm = rs.permutation(idx)
        for b in range(0, len(perm), A.batch):
            B = perm[b:b + A.batch]
            for g in opt.param_groups: g["lr"] = A.lr * (.05 + .95 * .5 * (1 + math.cos(math.pi * t / T)))
            opt.zero_grad()
            for i in B:
                mv, rest = features(items[i]["g"]); p = m(mv, rest)[0]; r, c = cell(items[i]["find"])
                patch = p[max(r - 1, 0):r + 2, max(c - 1, 0):c + 2].mean()
                ring = p[tb == tb[r, c]].mean()  # likelihood of the place given the distance ...
                loss = -torch.log(patch / (ring + 1e-12) + 1e-3)
                if isinstance(m, Walk): loss = loss - A.dist * torch.log(ring + 1e-9)  # ... and of the distance itself
                (loss / len(B)).backward(); tot += loss.item() / len(perm)
            reg = sum(((v - ref[k]) ** 2).sum() for k, v in m.named_parameters()) * A.l2 / len(idx); reg.backward()
            torch.nn.utils.clip_grad_norm_(m.parameters(), 5.); opt.step(); t += 1
    return m, tot


def summary(rows, names, base="ring"):
    rs = np.random.RandomState(0); cl = np.array([r["cluster"] for r in rows]); u = np.unique(cl)
    if len(u) < 10: print("  fewer than 10 blocks: no interval", flush=True)
    draws = [np.concatenate([np.flatnonzero(cl == c) for c in rs.choice(u, len(u))]) for _ in range(3000)]
    for n in names:
        v = {q: np.array([r[n][q] for r in rows]) for q in ("R", "ll", "km2")}; d = {q: v[q] - np.array([r[base][q] for r in rows]) for q in v}
        ci = lambda q: np.round(np.quantile([d[q][s].mean() for s in draws], [.025, .975]), 3).tolist() if len(u) >= 10 else None
        print(f"{n:8s} R {v['R'].mean():.3f}  area km2 median {np.median(v['km2']):.1f} mean {v['km2'].mean():.1f}  ll {v['ll'].mean():.3f}"
              + ("" if n == base else f" | vs {base}: dR {d['R'].mean():+.3f} {ci('R')} dll {d['ll'].mean():+.3f} {ci('ll')} wins {(d['ll'] > 0).sum()}/{len(rows)}"), flush=True)


def main():
    a = argparse.ArgumentParser()
    for k, v in dict(types=2, steps=180, epochs=6, lr=.12, l2=.5, dist=.3, folds=5, batch=8, seed=0, name="walk").items(): a.add_argument("--" + k, type=type(v), default=v)
    a.add_argument("--final", action="store_true"); a.add_argument("--static", action="store_true"); A = a.parse_args(); dev = "cuda"
    items = load(["arizona"], dev); d = np.array([np.hypot(*i["find"]) for i in items]); rows = []; t0 = time.time()
    with torch.no_grad(): nrest = features(items[0]["g"])[1].shape[1]
    mk = {"static": lambda: Static(nrest)}
    if not A.static: mk["walk"] = lambda: Walk(A.types, A.steps)
    def run(models, its, w):
        for it in its:
            r = dict(id=it["id"], set=it["set"], cat=it["cat"], cluster=block(it), d=float(np.hypot(*it["find"])), ring=score(on_rings(np.ones((N, N)), w[it["set"]]), it["find"])); ps = {}
            for n, m in models.items():
                with torch.no_grad(): p = m(*features(it["g"]))[0].double().cpu().numpy()
                ps[n] = on_rings(p, w[it["set"]]); r[n] = score(ps[n], it["find"])
            if len(ps) == 2: r["both"] = score(combine(ps["static"], ps["walk"], w[it["set"]]), it["find"])
            rows.append(r)
    if A.final:
        models = {n: train(items, range(len(items)), f, A, dev)[0] for n, f in mk.items()}
        torch.save({n: m.state_dict() for n, m in models.items()}, os.path.join(ROOT, f"model_{A.name}.pt"))
        test = load(["yosemite", "northeast"], dev); run(models, test, {k: radial(quart=v) for k, v in PUBLISHED.items()})
    else:
        fs, ng = folds(items, A.folds); print(len(items), "incidents,", ng, "separate areas", [len(f) for f in fs], flush=True)
        for te in fs:
            tr = [i for i in range(len(items)) if i not in te]; models = {}; msg = []
            for n, f in mk.items(): models[n], l = train(items, tr, f, A, dev); msg.append(f"{n} train {l:.3f}")
            run(models, [items[i] for i in te], {"arizona": radial(train=d[tr])}); print(msg, f"{time.time()-t0:.0f}s", flush=True)
    names = [n for n in ("ring", "static", "walk", "both") if n in rows[0]]
    if A.final: print("== PRIMARY: all test incidents", len(rows)); summary(rows, names)
    for s in sorted({r["set"] for r in rows}):
        print("==", s, len({r["cluster"] for r in rows if r["set"] == s}), "blocks", len(R := [r for r in rows if r["set"] == s])); summary(R, names)
        H = [r for r in R if r["cat"] == "Hiker"]
        if len(H) < len(R): print("-- hikers", len(H)); summary(H, names)
    os.makedirs(os.path.join(ROOT, "results"), exist_ok=True)
    json.dump(dict(args=vars(A), rows=rows), open(os.path.join(ROOT, "results", f"result_{A.name}{'_final' if A.final else ''}.json"), "w"))


if __name__ == "__main__":
    main()
