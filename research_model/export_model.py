"""Writes the final model for the browser, and a reference map from this code for the browser test."""
import gzip, json, os, sys
import numpy as np
import torch
from evaluate import KEYS, N, PUBLISHED, Static, combine, on_rings, radial
from walk import MOVE, REST, Walk, features
ROOT = os.path.dirname(os.path.abspath(__file__))
name, grid_id = sys.argv[1], int(sys.argv[2])
args = json.load(open(os.path.join(ROOT, "results", f"result_{name}_final.json")))["args"]
state = torch.load(os.path.join(ROOT, f"model_{name}.pt"), map_location="cpu")
walk, static = Walk(args["types"], args["steps"]), Static(len(REST))
walk.load_state_dict(state["walk"]); static.load_state_dict(state["static"])
rounded = lambda v: json.loads(json.dumps(v.tolist()), parse_float=lambda x: round(float(x), 6))
weights = {k: rounded(v) for k, v in walk.state_dict().items() if k != "angle"}; weights["steps"] = args["steps"]
out = dict(name=name, moveFeatures=MOVE, restFeatures=REST, walk=weights, static=rounded(static.b.detach()), blend=float(sys.argv[3]) if len(sys.argv) > 3 else 0.0)
d = os.path.join(ROOT, "export"); os.makedirs(d, exist_ok=True)
json.dump(out, open(os.path.join(d, "walk.json"), "w"))
z = np.load(os.path.join(ROOT, "grids", f"{grid_id:03d}.npz"))
dem = np.round(z["dem"] * 4) / 4; area = {k: np.round(z[k] * 16).astype(np.uint8) for k in KEYS[1:]}
g = {"dem": torch.tensor(dem)[None], **{k: torch.tensor(v / 16, dtype=torch.float32)[None] for k, v in area.items()}}
w = radial(quart=PUBLISHED["yosemite"])
with torch.no_grad(): p = combine(*[on_rings(m(*features(g))[0].double().numpy(), w) for m in (static, walk)], w)
blob = (dem * 4).astype(np.int16).tobytes() + b"".join(area[k].tobytes() for k in KEYS[1:]) + p.astype(np.float32).tobytes()
open(os.path.join(d, "final.bin.gz"), "wb").write(gzip.compress(blob, 9))
print("exported", p.shape, p.max())
