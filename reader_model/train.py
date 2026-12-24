"""Fine-tune on a GPU. usage: train.py DATA_DIR OUT.pt --layers 0,1,2,... [--epochs 3] [--seed 1]"""
import argparse, json, time
import numpy as np
import torch
from torch.nn.functional import cross_entropy
from model import Reader

a = argparse.ArgumentParser(); a.add_argument("data"); a.add_argument("out"); a.add_argument("--layers", default="0,1,2,3,4,5,6,7")
a.add_argument("--epochs", type=float, default=3); a.add_argument("--seed", type=int, default=1); a.add_argument("--lr", type=float, default=5e-5); a.add_argument("--batch", type=int, default=64)
a = a.parse_args()
torch.manual_seed(a.seed); rng = np.random.default_rng(a.seed)
picks = [int(x) for x in a.layers.split(",")]
D, V = (dict(np.load(f"{a.data}/{n}.npz")) for n in ("train", "dev"))
vocab = len(json.load(open(f"{a.data}/vocab.json"))["pieces"])
m = Reader(vocab, len(picks)); m.load_base(f"{a.data}/base.npz", picks); m.cuda()

def batch(d, idx):
    p, n = d["ptr"], len(idx); L = max(p[i + 1] - p[i] for i in idx)
    x, t = np.ones((n, L), np.int64), np.full((n, L), -100, np.int64)
    for r, i in enumerate(idx): k = p[i + 1] - p[i]; x[r, :k] = d["ids"][p[i]:p[i + 1]]; t[r, :k] = d["tags"][p[i]:p[i + 1]]
    f = lambda v: torch.from_numpy(v).cuda(non_blocking=True)
    return f(x), f(t), f(d["y"][idx].astype(np.int64))

def epoch(d):
    """Shuffled batches of similar length."""
    n = len(d["ptr"]) - 1; length = np.diff(d["ptr"]); o = rng.permutation(n)
    for s in range(0, n, a.batch * 50):
        c = o[s:s + a.batch * 50]; c = c[np.argsort(length[c], kind="stable")]
        b = [c[j:j + a.batch] for j in range(0, len(c), a.batch)]
        for j in rng.permutation(len(b)): yield b[j]

heads = [p for n, p in m.named_parameters() if n.split(".")[0] in ("tag", "intent", "category")]
hid = {id(p) for p in heads}
opt = torch.optim.AdamW([{"params": [p for p in m.parameters() if id(p) not in hid], "lr": a.lr}, {"params": heads, "lr": 10 * a.lr}], weight_decay=0.01)
n = len(D["ptr"]) - 1; total = int(a.epochs * (n // a.batch + 1))
sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, s / 300) * max(0.01, 1 - s / total))

@torch.no_grad()
def check():
    m.eval(); hit = np.zeros(4)
    for s in range(0, len(V["ptr"]) - 1, 64):
        x, t, y = batch(V, np.arange(s, min(s + 64, len(V["ptr"]) - 1)))
        g, i, c = m(x, x != 1); k = t >= 0
        hit += [(i.argmax(-1) == y[:, 0]).sum().item(), (c.argmax(-1) == y[:, 1]).sum().item(), (g.argmax(-1) == t)[k].sum().item(), k.sum().item()]
    m.train(); q = len(V["ptr"]) - 1
    return f"dev intent {hit[0] / q:.3f} category {hit[1] / q:.3f} tag {hit[2] / hit[3]:.3f}"

step, t0, run = 0, time.time(), 0.0; m.train()
while step < total:
    for idx in epoch(D):
        if step >= total: break
        x, t, y = batch(D, idx)
        x = torch.where((torch.rand(x.shape, device="cuda") < 0.03) & (t == 0), 3, x)  # unknown pieces happen in the field
        with torch.autocast("cuda", torch.bfloat16):
            g, i, c = m(x, x != 1)
        loss = cross_entropy(g.float().flatten(0, 1), t.flatten(), label_smoothing=0.02) + 0.5 * cross_entropy(i.float(), y[:, 0], label_smoothing=0.05) + 0.5 * cross_entropy(c.float(), y[:, 1], label_smoothing=0.05)
        opt.zero_grad(set_to_none=True); loss.backward()
        torch.nn.utils.clip_grad_norm_(m.parameters(), 1.0); opt.step(); sched.step()
        step += 1; run += loss.item() if step % 50 == 0 else 0
        if step % 500 == 0 or step == total: print(step, total, f"loss {run / 10:.4f} {time.time() - t0:.0f}s {check()} {torch.cuda.max_memory_allocated() >> 20} MiB", flush=True); run = 0.0
torch.save({"layers": picks, "state": {k: v.half().cpu() for k, v in m.state_dict().items()}}, a.out)
