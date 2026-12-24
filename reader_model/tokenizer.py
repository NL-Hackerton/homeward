"""Tokenizer shared by training, export and evaluation. app/src/engine/reader.ts is a port of the same rules."""
import json
from tokenizers import Regex, Tokenizer, models, normalizers, pre_tokenizers

INVISIBLE = "[\\x00-\\x08\\x0E-\\x1F\\x7F-\\x9F\\u00AD\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\uFE00-\\uFE0F\\uFEFF]"

def fold(text):
    """Lower-case a message typed mostly in capitals. Length in code points never changes."""
    up = sum(c.isupper() for c in text); low = sum(c.islower() for c in text)
    if up < 8 or up < 3 * low: return text
    return "".join(c.lower() if len(c.lower()) == 1 else c for c in text)

def make(vocab):
    """vocab: list of [piece, score]; ids 0 to 3 are <s>, <pad>, </s>, <unk>."""
    t = Tokenizer(models.Unigram([(p, s) for p, s in vocab], unk_id=3, byte_fallback=False))
    t.normalizer = normalizers.Sequence([normalizers.Replace(Regex(INVISIBLE), ""), normalizers.NFKC(), normalizers.Replace(Regex("\\s+"), " "), normalizers.Strip()])
    t.pre_tokenizer = pre_tokenizers.Metaspace(replacement="▁", prepend_scheme="always", split=True)
    return t

def load(path):
    d = json.load(open(path))
    return make(list(map(list, zip(d["pieces"], d["scores"]))))

def encode(tok, text, limit=256):
    """Ids with <s> and </s>, and code point offsets for the pieces between them."""
    e = tok.encode(fold(text), add_special_tokens=False)
    ids, off = e.ids[: limit - 2], e.offsets[: limit - 2]
    out = []
    for a, b in off:  # a leading space belongs to the piece in Metaspace; drop it from the offset
        while a < b and text[a].isspace(): a += 1
        out.append((a, b))
    return [0] + ids + [2], out
