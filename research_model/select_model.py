"""Applies the selection rule written in docs/PREREGISTRATION.md to the cross-validation results."""
import glob, json, os
import numpy as np

ROOT = os.path.dirname(os.path.abspath(__file__))
out = []
for p in sorted(glob.glob(os.path.join(ROOT, "results", "result_k*.json"))):
    if p.endswith("_final.json"): continue
    rows = json.load(open(p))["rows"]; rs = np.random.RandomState(0)
    cl = np.array([r["cluster"] for r in rows]); u = np.unique(cl)
    draws = [np.concatenate([np.flatnonzero(cl == c) for c in rs.choice(u, len(u))]) for _ in range(3000)]
    d = np.array([r["both"]["ll"] - r["ring"]["ll"] for r in rows])
    lo, hi = np.quantile([d[s].mean() for s in draws], [.025, .975])
    out.append((os.path.basename(p)[7:-5], float(np.mean([r["both"]["ll"] for r in rows])), float(hi - lo)))
top = max(o[1] for o in out)
for n, ll, w in out: print(f"{n:10s} log-likelihood {ll:.5f}  interval width {w:.5f}  {'eligible' if ll >= top - 0.01 else ''}")
print("selected:", min((o for o in out if o[1] >= top - 0.01), key=lambda o: o[2])[0])
