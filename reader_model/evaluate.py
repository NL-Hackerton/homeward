"""Scores prediction files made by predict.ts. usage: evaluate.py ROWS.jsonl PRED.json [...] [--errors]"""
import json, sys
import metrics
files = [a for a in sys.argv[1:] if not a.startswith("--")]
rows = [json.loads(l) for l in open(files[0])]
for f in files[1:]:
    d = json.load(open(f))
    P = [(r["intent"], r["category"], [tuple(s[:3]) for s in r["spans"]]) for r in d["results"]]
    s = metrics.score(rows, P)
    print(f, d["load_ms"], d["median_ms"], d["p95_ms"]); print(" ", metrics.line(s))
    print("  " + "  ".join(f"{k} {v['exact_f1']}/{v['partial_f1']}" for k, v in s["all"]["spans"].items()))
    if "--errors" in sys.argv:
        for r, p in zip(rows, P):
            t = r["text"]; g = {tuple(x) for x in r["spans"]}; q = set(p[2]); e = []
            if r["intent"] != p[0]: e.append(f"{r['intent']}->{p[0]}")
            if r["category"] != p[1]: e.append(f"{r['category']}->{p[1]}")
            e += [f"-{l}[{t[a:b]}]" for a, b, l in sorted(g - q)] + [f"+{l}[{t[a:b]}]" for a, b, l in sorted(q - g)]
            if e: print("   ", t[:110], "|", " ".join(e))
