"""Downloads the base model and the plain text that prepare.py uses to count pieces. usage: corpus.py CACHE_DIR
Text: Tatoeba sentences (CC BY 2.0 FR) and random Wikipedia articles (CC BY-SA). Neither is used as training text."""
import bz2, json, random, sys, time, urllib.request
from pathlib import Path
cache = Path(sys.argv[1]); (cache / "corp").mkdir(parents=True, exist_ok=True)
get = lambda url: urllib.request.urlopen(url, timeout=60).read()
for name in ("model.safetensors", "tokenizer.json"):
    urllib.request.urlretrieve(f"https://huggingface.co/intfloat/multilingual-e5-small/resolve/main/{name}", cache / f"e5-{name}")
for lang in ("eng", "kor", "jpn", "spa"):
    raw = bz2.decompress(get(f"https://downloads.tatoeba.org/exports/per_language/{lang}/{lang}_sentences.tsv.bz2")).decode()
    (cache / f"corp/{lang}.tat.txt").write_text("\n".join(l.split("\t")[2] for l in raw.splitlines()))
random.seed(1)
for lang, total, pages in (("en", 6400000, 30), ("ko", 640000, 23), ("ja", 1380000, 12), ("es", 1840000, 12)):
    with open(cache / f"corp/{lang}.wiki.txt", "w") as f:
        for _ in range(pages):
            url = f"https://datasets-server.huggingface.co/rows?dataset=wikimedia/wikipedia&config=20231101.{lang}&split=train&offset={random.randrange(total - 100)}&length=100"
            for row in json.loads(get(url))["rows"]: f.write(row["row"]["text"][:6000] + "\n")
            time.sleep(0.5)
