"""Scores used for the model and the baseline."""
import collections
LABELS = ["AGE", "LAST_SEEN", "PLACE", "ITEM", "HEADING", "CONDITION", "COVERAGE"]

def f1(tp, pred, gold): return round(2 * tp / (pred + gold), 4) if pred + gold else None

def score(rows, preds):
    """preds: (intent, category, [(start, end, label)]). Partial match: same label and any overlap, one to one."""
    out = {}
    for lang in ["all", "en", "ko", "ja", "es"]:
        k = [(r, p) for r, p in zip(rows, preds) if lang in ("all", r["lang"])]
        n = collections.defaultdict(lambda: [0, 0, 0, 0])
        for r, (_, _, spans) in k:
            gold = [tuple(s) for s in r["spans"]]; used = set()
            for s in gold: n[s[2]][3] += 1; n["all"][3] += 1
            for s in spans:
                s = tuple(s)
                n[s[2]][2] += 1; n["all"][2] += 1
                if s in gold: n[s[2]][0] += 1; n["all"][0] += 1
                m = next((g for g in gold if g not in used and g[2] == s[2] and s[0] < g[1] and g[0] < s[1]), None)
                if m: used.add(m); n[s[2]][1] += 1; n["all"][1] += 1
        out[lang] = {"messages": len(k), "intent_accuracy": round(sum(r["intent"] == p[0] for r, p in k) / len(k), 4), "category_accuracy": round(sum(r["category"] == p[1] for r, p in k) / len(k), 4),
                     "spans": {l: {"gold": n[l][3], "exact_f1": f1(n[l][0], n[l][2], n[l][3]), "partial_f1": f1(n[l][1], n[l][2], n[l][3])} for l in ["all"] + LABELS}}
    return out

def line(s):
    return "  ".join(f"{l}: int {v['intent_accuracy']:.3f} cat {v['category_accuracy']:.3f} ex {v['spans']['all']['exact_f1']:.3f} pa {v['spans']['all']['partial_f1']:.3f}" for l, v in s.items())
