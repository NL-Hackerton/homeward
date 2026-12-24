"""Writes one grid, one set of weights and the expected walk result, used to check the browser engine against this code."""
import gzip, json, os, sys
import numpy as np
import torch
from walk import Walk, features
ROOT = os.path.dirname(os.path.abspath(__file__))
KEYS = ("road", "trail", "stream", "rail", "water", "wood", "rock", "wet", "built")
z = np.load(os.path.join(ROOT, "grids", f"{int(sys.argv[1]):03d}.npz"))
dem = np.round(z["dem"] * 4) / 4
area = {k: np.round(z[k] * 16).astype(np.uint8) for k in KEYS}
g = {"dem": torch.tensor(dem)[None], **{k: torch.tensor(area[k] / 16, dtype=torch.float32)[None] for k in KEYS}}
torch.manual_seed(3); m = Walk(2, 60)
with torch.no_grad():
    for p in m.parameters(): p.add_(torch.randn_like(p) * 0.3)
    out = m(*features(g))[0].numpy()
w = {k: v.tolist() for k, v in m.state_dict().items() if k != "angle"}; w["steps"] = m.steps
d = os.path.join(ROOT, "fixture"); os.makedirs(d, exist_ok=True)
json.dump(dict(origin=z["ipp"].tolist(), weights=w, layers=KEYS), open(os.path.join(d, "walk.json"), "w"))
blob = (dem * 4).astype(np.int16).tobytes() + b"".join(area[k].tobytes() for k in KEYS) + out.astype(np.float32).tobytes()
open(os.path.join(d, "walk.bin.gz"), "wb").write(gzip.compress(blob, 9))
print(out.sum(), out.max(), len(blob))
