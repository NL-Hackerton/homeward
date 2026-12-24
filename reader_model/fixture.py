"""Token ids and offsets from the Python tokenizer, used by app/test/reader.test.ts. usage: fixture.py DATA_DIR"""
import json, sys
from pathlib import Path
import tokenizer as T
here = Path(__file__).parent
tok = T.load(Path(sys.argv[1]) / "vocab.json")
texts = [json.loads(l)["text"] for n in ("test", "dev") for l in open(here / f"data/{n}.jsonl")]
texts += ["", "   ", "a", "  two  spaces\tand\na line ", "ＦＵＬＬ　ｗｉｄｔｈ １２時", "ｶﾞｿﾘﾝｽﾀﾝﾄﾞ", "emoji 🙂🙂 here", "کوه", "½ mile ㎞", "zero\u200bwidth", "e\u0301l nin\u0303o", "ALL CAPS MESSAGE NEAR THE OLD MILL"]
rows = []
for t in texts:
    ids, off = T.encode(tok, t, 100000)
    utf16 = lambda i: len(t[:i].encode("utf-16-le")) // 2
    rows.append([t, ids[1:-1], [utf16(x) for p in off for x in p]])
out = here / "../app/test/fixtures/reader-tokens.json"; out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
print(len(rows), "messages", out.stat().st_size, "bytes")
