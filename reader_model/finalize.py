"""Scores the released model once on the test set and writes results.json.
usage: finalize.py DATA_DIR MODEL_DIR   (MODEL_DIR as written by export.py, with test.json and float/test.json from predict.ts)"""
import collections, gzip, hashlib, json, random, sys
from pathlib import Path
import metrics
from baseline import Baseline
here, data, model = Path(__file__).parent, Path(sys.argv[1]), Path(sys.argv[2])
load = lambda p: [json.loads(l) for l in open(p)]
train, dev, test = load(data / "train.jsonl"), load(here / "data/dev.jsonl"), load(here / "data/test.jsonl")

def preds(p): return [(r["intent"], r["category"], [tuple(s[:3]) for s in r["spans"]]) for r in json.load(open(p))["results"]]
def interval(rows, P, get, n=1000):
    r, v, k = random.Random(0), [], range(len(rows))
    for _ in range(n):
        i = r.choices(k, k=len(rows)); v.append(get([rows[j] for j in i], [P[j] for j in i]))
    v.sort(); return [round(v[int(n * .025)], 4), round(v[int(n * .975)], 4)]
def exact(rows, P):
    tp = sum(len({tuple(s) for s in r["spans"]} & set(p[2])) for r, p in zip(rows, P))
    return 2 * tp / (sum(len(r["spans"]) for r in rows) + sum(len(p[2]) for p in P))

systems = {"model_int8": preds(model / "test.json"), "model_float32": preds(model / "float/test.json")}
b = Baseline(train); systems["rule_baseline"] = [b.read(r) for r in test]
out = {"test_sha256": hashlib.sha256((here / "data/test.jsonl").read_bytes()).hexdigest(), "scores": {}}
for k, P in systems.items():
    s = metrics.score(test, P)
    s["all"]["intent_interval_95"] = interval(test, P, lambda r, p: sum(a["intent"] == q[0] for a, q in zip(r, p)) / len(r))
    s["all"]["category_interval_95"] = interval(test, P, lambda r, p: sum(a["category"] == q[1] for a, q in zip(r, p)) / len(r))
    s["all"]["exact_f1_interval_95"] = interval(test, P, exact)
    c = collections.Counter((r["intent"], p[0]) for r, p in zip(test, P) if r["intent"] != p[0])
    s["all"]["intent_confusions"] = {f"{a} read as {q}": n for (a, q), n in c.most_common()}
    out["scores"][k] = s; print(k, metrics.line(s))

a, f = systems["model_int8"], systems["model_float32"]
out["int8_versus_float32"] = {"same_intent": sum(x[0] == y[0] for x, y in zip(a, f)), "same_category": sum(x[1] == y[1] for x, y in zip(a, f)), "same_spans": sum(set(x[2]) == set(y[2]) for x, y in zip(a, f)), "messages": len(test)}

# Recall split by whether the exact span text also occurs as a span in the training data.
known = {(r["lang"], r["text"][x:y].lower()) for r in train for x, y, _ in r["spans"]}
texts = {r["text"] for r in train}
split = {}
for k, P in systems.items():
    n = {"seen": [0, 0], "unseen": [0, 0]}
    for r, p in zip(test, P):
        for x, y, l in r["spans"]:
            q = n["seen" if (r["lang"], r["text"][x:y].lower()) in known else "unseen"]; q[1] += 1; q[0] += (x, y, l) in p[2]
    split[k] = {s: {"gold": v[1], "exact_recall": round(v[0] / max(v[1], 1), 4)} for s, v in n.items()}
out["exact_recall_by_span_text_in_training"] = split
out["test_messages_in_training"] = sum(r["text"] in texts for r in test)
count = lambda rows: dict(collections.Counter(r["lang"] for r in rows))
out["data"] = {"train": count(train), "train_generated": sum(r["src"] == "generated" for r in train), "train_from_authored": sum(r["src"] == "authored" for r in train),
               "authored_sentences": {l: sum(1 for x in open(here / f"data/authored.{l}.txt") if x.strip()) for l in ("en", "ko", "ja", "es")}, "dev": count(dev), "test": count(test)}
out["files"] = {n: {"bytes": len(d := (model / n).read_bytes()), "gzip_bytes": len(gzip.compress(d, 9))} for n in ("reader.onnx", "reader.json")}
run = json.load(open(model / "test.json"))
out["latency_bun_ms"] = {k: run[k] for k in ("load_ms", "median_ms", "p95_ms")}
(here / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(out["int8_versus_float32"], split, out["files"], out["latency_bun_ms"], out["test_messages_in_training"])
