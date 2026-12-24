"""Trim the vocabulary of intfloat/multilingual-e5-small and turn the data into arrays.

usage: prepare.py CACHE_DIR OUT_DIR [VOCAB_SIZE]
CACHE_DIR holds e5-model.safetensors, e5-tokenizer.json and corp/*.txt (plain text used only to count pieces).
"""
import collections, glob, json, sys
from pathlib import Path
import numpy as np
from safetensors.numpy import load_file
from tokenizers import Tokenizer
import tokenizer as T
sys.path.insert(0, str(Path(__file__).parent / "data"))
from generate import CATEGORIES, INTENTS, LABELS

cache, out, size = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]) if len(sys.argv) > 3 else 28000
here = Path(__file__).parent; out.mkdir(parents=True, exist_ok=True)
rows = [json.loads(l) for l in open(out / "train.jsonl")]
full = [tuple(x) for x in json.load(open(cache / "e5-tokenizer.json"))["model"]["vocab"]]
index = {p: i for i, (p, _) in enumerate(full)}
big = T.make(full[:250002])

# Pieces that run across the edge of a labelled span more often than not would make exact spans impossible.
cross, seen = collections.Counter(), collections.Counter()
for r, e in zip(rows, big.encode_batch([T.fold(r["text"]) for r in rows], add_special_tokens=False)):
    edges = {x for a, b, _ in r["spans"] for x in (a, b)}
    for i, (a, b) in zip(e.ids, e.offsets):
        while a < b and r["text"][a].isspace(): a += 1
        seen[i] += 1
        if any(a < x < b for x in edges): cross[i] += 1
drop = {i for i, c in cross.items() if c >= 2 and c > 0.3 * seen[i] and len(full[i][0]) > 1}
print("pieces dropped for crossing span edges:", len(drop))

freq = collections.Counter()
for lang, names in {"en": ["eng.tat", "en.wiki"], "ko": ["kor.tat", "ko.wiki"], "ja": ["jpn.tat", "ja.wiki"], "es": ["spa.tat", "es.wiki"]}.items():
    c = collections.Counter()
    for n in names:
        f = cache / "corp" / f"{n}.txt"
        lines = f.read_text().splitlines()
        step = max(1, len(lines) // 120000)
        for e in big.encode_batch(lines[::step], add_special_tokens=False): c.update(e.ids)
    total = sum(c.values())
    print(lang, "corpus pieces", total)
    for i, k in c.items(): freq[i] += k / total
for i, k in seen.items(): freq[i] += 1e-3 * min(k, 50) / 50  # everything the task data uses comes first

def wanted_char(ch):
    o = ord(ch)
    if o < 0x250 or 0x3040 <= o <= 0x30FF or 0xAC00 <= o <= 0xD7A3 or 0x2010 <= o <= 0x2027 or 0x3000 <= o <= 0x301F: return True
    if 0x4E00 <= o <= 0x9FFF:
        try: ch.encode("shift_jis"); return True
        except UnicodeEncodeError: return False
    return False
def in_scope(p): return all(c == "▁" or wanted_char(c) for c in p)

keep = {0, 1, 2, 3} | {i for i, (p, _) in enumerate(full[:250002]) if len(p) == 1 and (p == "▁" or wanted_char(p))}
print("single characters kept:", len(keep))
for i, _ in freq.most_common():
    if len(keep) >= size: break
    if i not in drop and in_scope(full[i][0]): keep.add(i)
keep = sorted(keep)
vocab = [[full[i][0], round(full[i][1], 3)] for i in keep]
json.dump({"pieces": [p for p, _ in vocab], "scores": [s for _, s in vocab]}, open(out / "vocab.json", "w"), ensure_ascii=False, separators=(",", ":"))
w = load_file(cache / "e5-model.safetensors")
w = {k.removeprefix("bert."): v for k, v in w.items()}
w["embeddings.word_embeddings.weight"] = w["embeddings.word_embeddings.weight"][keep]
np.savez(out / "base.npz", **{k: v.astype(np.float32) for k, v in w.items() if "position_ids" not in k and "pooler" not in k})

tok = T.load(out / "vocab.json")
names = list(LABELS.values())
def arrays(rows):
    ids, tags, ptr, y, miss, spans, unk = [], [], [0], [], 0, 0, 0
    for r in rows:
        x, off = T.encode(tok, r["text"])
        t = [-100] + [0] * len(off) + [-100]
        for a, b, l in r["spans"]:
            k = names.index(l); hit = [j for j, (p, q) in enumerate(off) if p < b and q > a and q > p]
            spans += 1
            if not hit: miss += 1; continue
            if off[hit[0]][0] != a or off[hit[-1]][1] != b: miss += 1
            for n, j in enumerate(hit): t[j + 1] = 1 + 2 * k + (n > 0)
        for j, (p, q) in enumerate(off):
            if p >= q: t[j + 1] = -100
        unk += x.count(3)
        ids += x; tags += t; ptr.append(len(ids)); y.append((INTENTS.index(r["intent"]), CATEGORIES.index(r["category"])))
    print(f"rows {len(rows)} pieces {len(ids)} unknown {unk} spans {spans} not aligned {miss} ({miss / max(spans, 1):.2%})")
    return dict(ids=np.array(ids, np.int32), tags=np.array(tags, np.int16), ptr=np.array(ptr), y=np.array(y))
np.savez(out / "train.npz", **arrays(rows))
np.savez(out / "dev.npz", **arrays([json.loads(l) for l in open(here / "data/dev.jsonl")]))
