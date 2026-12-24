"""Compositional generator of synthetic reports and field messages.

Notation inside grammar strings
  <name>     expand a rule or call a number function
  {X:text}   token span; X is one of A L P I H C V (see LABELS)
  (을)       Korean particle chosen from the final sound before it
"""
import json, random, re, sys, unicodedata
from pathlib import Path
import g_en, g_ko, g_ja, g_es, words

HERE = Path(__file__).parent
LABELS = {"A": "AGE", "L": "LAST_SEEN", "P": "PLACE", "I": "ITEM", "H": "HEADING", "C": "CONDITION", "V": "COVERAGE"}
INTENTS = ["report", "searched", "clue", "sighting", "found", "other"]
CATEGORIES = ["hiker", "dementia", "child", "autism", "hunter", "despondent", "unknown"]
GRAMMAR = {l: words.extend(m.G, l) for l, m in (("en", g_en), ("ko", g_ko), ("ja", g_ja), ("es", g_es))}
W = {
 "w": "one two three four five six seven eight nine ten eleven twelve".split(),
 "e": "una dos tres cuatro cinco seis siete ocho nueve diez once doce".split(),
 "k": "한 두 세 네 다섯 여섯 일곱 여덟 아홉 열 열한 열두".split(),
 "j": "一 二 三 四 五 六 七 八 九 十 十一 十二".split(),
}
RULE = re.compile(r"<([^<>]+)>")

def clock(r, lang):
    h, m = r.randrange(24), r.choice([0, 0, 0, 0, 30, 30, 15, 45, r.randrange(60)])
    h12 = h % 12 or 12
    if lang == "en":
        ap = "am" if h < 12 else "pm"
        f = r.randrange(16)
        if f < 4: return f"{h12}{'' if m == 0 else f':{m:02d}'}{r.choice(['', ' '])}{r.choice([ap, ap, ap.upper(), ap[0] + '.m.'])}"
        if f < 7: return f"{h:02d}:{m:02d}"
        if f == 7: return f"{h:02d}{m:02d}"
        if f == 8: return f"{h:02d}{m:02d} hrs"
        if f == 9: return f"{h12}:{m:02d}"
        if f == 10: return f"{h12} o'clock"
        if f == 11: return f"{W['w'][h12 - 1]}{r.choice(['', ' thirty', ' ' + ap, ' in the ' + ('morning' if h < 12 else 'afternoon' if h < 18 else 'evening')])}"
        if f == 12: return f"{r.choice(['half past', 'quarter past', 'quarter to', 'ten past', 'twenty to'])} {r.choice([str(h12), W['w'][h12 - 1]])}"
        if f == 13: return f"{h12} in the {'morning' if h < 12 else 'afternoon' if h < 18 else 'evening'}"
        return f"{h12}:{m:02d} {ap}"
    if lang == "ko":
        ap = r.choice(["오전", "오전", "아침" if h > 5 else "새벽"]) if h < 12 else r.choice(["오후", "오후", "저녁" if 17 < h < 21 else "밤" if h > 20 else "낮"])
        mm = "" if m == 0 else r.choice([f" {m}분", f" {m}분", " 반" if m == 30 else f" {m}분"])
        f = r.randrange(10)
        if f < 4: return f"{ap} {h12}시{mm}"
        if f < 6: return f"{h12}시{mm}"
        if f == 6: return f"{h}시{mm}"
        if f == 7: return f"{h:02d}:{m:02d}"
        return f"{r.choice([ap + ' ', ''])}{W['k'][h12 - 1]}{r.choice(['', ' '])}시{mm}"
    if lang == "ja":
        ap = r.choice(["午前", "午前", "朝" if h > 4 else "深夜"]) if h < 12 else r.choice(["午後", "午後", "夕方" if 15 < h < 19 else "夜" if h > 18 else "昼"])
        mm = "" if m == 0 else ("半" if m == 30 and r.random() < .6 else f"{m}分")
        f = r.randrange(10)
        if f < 4: return f"{ap}{h12 % 12 if ap == '午後' and h12 == 12 else h12}時{mm}"
        if f < 6: return f"{h}時{mm}"
        if f == 6: return f"{h12}時{mm}"
        if f == 7: return f"{h:02d}:{m:02d}"
        if f == 8: return f"{ap}の{h12}時{mm}"
        return f"{W['j'][h12 - 1]}時{mm}"
    return f"{h}:{m:02d}" if r.random() < .7 else r.choice([f"{h12}:{m:02d} {'am' if h < 12 else 'pm'}", f"{h}.{m:02d}", f"{h12}:{m:02d}", f"{h:02d}:{m:02d} h"])

def spanish_clock(r):
    h = r.randrange(24); h12 = h % 12 or 12
    art = "la" if h12 == 1 else "las"
    n = r.choice([str(h12), W["e"][h12 - 1]])
    tail = r.choice(["", "", "", " y media", " y cuarto", " menos cuarto", " y diez", f":{r.randrange(10, 60)}", " en punto"])
    if tail.startswith(":"): n = str(h12)
    part = r.choice(["", "", " de la mañana" if 4 < h < 12 else " de la madrugada" if h < 5 else " de la tarde" if h < 20 else " de la noche"])
    if r.random() < .12: return f"las {max(h, 2)}:{r.randrange(60):02d}"
    return f"{art} {n}{tail}{part}"

def number(r, name, lang):
    """Rules that produce numbers. Returns None if the name is not one of them."""
    if name == "clock": return clock(r, lang)
    if name == "la": return spanish_clock(r)
    if name == "clockla": return "a " + spanish_clock(r)
    if name == "a18": return str(r.randrange(18, 97))
    if name == "n12b": return str(r.randrange(2, 16))
    if name == "mo": return str(r.randrange(14, 36))
    if name == "m60": return str(r.choice([5, 10, 15, 20, 25, 30, 40, 45, 50, 90, r.randrange(3, 59)]))
    if m := re.fullmatch(r"([wekj])12(b?)", name): return r.choice(W[m[1]][1:])
    if m := re.fullmatch(r"n(\d+)", name): return str(r.randrange(2 if name == "n12" else 1, int(m[1]) + 1))
    return None

FINAL = {"0": 1, "1": 8, "2": 0, "3": 1, "4": 0, "5": 0, "6": 1, "7": 8, "8": 8, "9": 0}
PART = {"은": "는", "이": "가", "을": "를", "과": "와", "으로": "로", "이에요": "예요", "이고": "고"}

def particles(s):
    def fix(m):
        c = m[1]
        k = (ord(c) - 0xAC00) % 28 if "가" <= c <= "힣" else FINAL.get(c, 1 if c.lower() in "lmnr" else 0)
        vowel = k == 0 or (m[3] == "으로" and k == 8)
        return c + m[2] + (PART[m[3]] if vowel else m[3])
    return re.sub(r"(.)(\}?)\((은|이|을|과|으로|이에요|이고)\)", fix, s)

def expand(r, lang, s, cat):
    g = GRAMMAR[lang]
    def sub(m):
        k = m[1]
        if k == "who": k = "who." + cat
        if k == "who.f1":
            k = "who." + cat
            if lang == "en" and cat == "unknown": return r.choice(["him", "her", "the missing man", "the missing woman", "the subject", "them", "our guy"])
            if lang == "es" and cat == "unknown": return r.choice(["el señor", "la señora", "el desaparecido", "la desaparecida", "la persona"])
            if lang == "ko" and cat == "unknown": return r.choice(["실종자", "대상자", "그분", "할머니", "할아버지", "아버지"])
        n = number(r, k, lang) if k not in g else None
        return n if n is not None else r.choice(g[k])
    for _ in range(30):
        t = RULE.sub(sub, s)
        if t == s:
            if lang == "es": t = re.sub(r"\b([Dd]e|[Aa]) el (?=[{\w])", lambda m: m[1] + "l ", t)
            if lang in words.RELATION:  # "below X" and the like stay outside the place span
                t = re.sub(r"(\{P:[^{}]*\})(?=에서|에 |에는|\(|[はでにをのへ])", lambda m: m[1] + (r.choice(words.RELATION[lang]) if r.random() < .12 else ""), t)
            return t
        s = t
    raise RuntimeError("unbounded rule: " + s)

def report(r, lang, cat):
    parts = [r.choice(GRAMMAR[lang]["open." + cat])]
    facts = ["f.seen"] * (r.random() < .9) + ["f.wear"] * (r.random() < .45) + ["f.cond"] * (r.random() < .4) + ["f.head"] * (r.random() < .2) + ["f.fluff"] * r.choice([0, 0, 1, 1, 2])
    if r.random() < .1: facts.append("f.seen")
    r.shuffle(facts)
    parts += [f"<{f}>" for f in facts]
    if "ageis" not in parts[0] and r.random() < .5:
        young = cat in ("child",) or (cat == "autism" and r.random() < .7)
        age = f"<ageis.{'child' if young else 'adult'}>"
        lead = {"en": ["", "", "age ", "he's ", "she is ", "aged "], "es": ["", "tiene ", "tiene ", "edad ", "de "], "ko": ["", "", "나이는 "], "ja": ["", "", "年齢は"]}[lang]
        tail = {"en": [""], "es": [""], "ko": ["", "(이고)", "(이에요)", "입니다"], "ja": ["", "です", "です"]}[lang]
        parts.insert(r.randrange(len(parts) + 1), r.choice(lead) + age + r.choice(tail))
    if r.random() < .15: r.shuffle(parts)
    if lang == "ja": seps = ["。", "。", "、", " ", "\n"]
    else: seps = [". ", ". ", ", ", ", ", " ", "\n", "; "]
    sep = r.choice(seps); mixed = r.random() < .4
    out = parts[0]
    for p in parts[1:]: out += (r.choice(seps) if mixed else sep) + p
    return out + r.choice(["", "", "。" if lang == "ja" else "."])

def message(r, lang):
    intent = r.choices(INTENTS, [32, 16, 16, 14, 10, 21])[0]
    if intent == "report":
        cat = r.choices(CATEGORIES, [15, 15, 15, 12, 12, 12, 19])[0]
        s = report(r, lang, cat)
    else:
        cat = "unknown" if r.random() < .6 else r.choice(CATEGORIES[:-1])
        core = r.choice(GRAMMAR[lang][intent])
        s = r.choice(GRAMMAR[lang]["pre"]) + core + r.choice(GRAMMAR[lang]["post"])
        if "<who" not in s and "<seen.who" not in s and "<neg" not in s: cat = "unknown"
        if cat != "unknown":  # keep the category only when the text states it
            probe = expand_marked(r, lang, s, cat)
            if probe is None: cat = "unknown"
            else: return intent, cat, particles(probe)
    return intent, cat, particles(expand(r, lang, s, cat))

def expand_marked(r, lang, s, cat):
    names = GRAMMAR[lang]["who." + cat]
    for _ in range(8):
        t = expand(r, lang, s, cat)
        plain = re.sub(r"\{(\w):([^{}]*)\}", r"\2", t)
        if any(RULE.sub("", n).split()[0] in plain and RULE.sub("", n).split()[-1] in plain for n in names): return t
    return None

SPAN = re.compile(r"\{([ALPIHCV]):([^{}]*)\}")
def parse(s):
    """Markup to plain text plus [start, end, label] in code points."""
    out, spans, last = "", [], 0
    for m in SPAN.finditer(s):
        out += s[last:m.start()]
        a = len(out); out += m[2]
        t = m[2]; a += len(t) - len(t.lstrip())
        spans.append([a, a + len(t.strip()), LABELS[m[1]]]); last = m.end()
    out += s[last:]
    assert "{" not in out and "}" not in out, s
    return out, spans

def edit(text, spans, i, j, new):
    """Replace text[i:j]; the edit lies fully inside or outside each span."""
    d = len(new) - (j - i); res = []
    for a, b, l in spans:
        if i >= b and not (i == b and j == b): pass
        elif j <= a: a, b = a + d, b + d
        elif i >= a and j <= b: b += d
        res.append([a, b, l])
    return text[:i] + new + text[j:], res

def noise(r, lang, text, spans):
    x = r.random()
    if lang in ("en", "es"):
        if x < .22: text = "".join(c.lower() if len(c.lower()) == 1 else c for c in text)
        elif x < .30: text = "".join(c.upper() if len(c.upper()) == 1 else c for c in text)
        if lang == "es" and r.random() < .15:
            text = "".join(unicodedata.normalize("NFD", c)[0] if c in "áéíóúÁÉÍÓÚ" else c for c in text)
    if r.random() < .15:  # drop punctuation
        for i in range(len(text) - 1, -1, -1):
            if text[i] in ".,;!。、" and not (0 < i < len(text) - 1 and text[i - 1].isdigit() and text[i + 1].isdigit()):
                text, spans = edit(text, spans, i, i + 1, " " if lang == "ja" and r.random() < .5 and not any(a <= i < b for a, b, _ in spans) else "")
    n = r.choice([0, 0, 0, 0, 0, 1, 1, 2]) if len(text) > 12 else 0
    for _ in range(n):  # typing errors in letters only
        i = r.randrange(1, len(text) - 1)
        if not (text[i].isalpha() and text[i + 1].isalpha()): continue
        k = r.randrange(4)
        inside = [a <= i and i + 2 <= b for a, b, _ in spans]
        outside = [i + 2 <= a or i >= b for a, b, _ in spans]
        if not all(p or q for p, q in zip(inside, outside)): continue
        if lang in ("en", "es"):
            new = [text[i + 1], text[i + 1] + text[i], text[i] + text[i] + text[i + 1], r.choice("abcdefghijklmnopqrstuvwxyz") + text[i + 1]][k]
            text, spans = edit(text, spans, i, i + 2, new)
        elif k == 0: text, spans = edit(text, spans, i, i + 2, text[i])
    if lang == "ko" and r.random() < .25:  # missing spaces
        for i in range(len(text) - 1, -1, -1):
            if text[i] == " " and r.random() < .4: text, spans = edit(text, spans, i, i + 1, "")
    if lang == "ja" and r.random() < .1:
        t = "".join(chr(ord(c) + 0xFEE0) if c.isascii() and c.isdigit() else c for c in text)
        if len(t) == len(text): text = t
    spans = [s for s in spans if s[1] > s[0]]
    for s in spans:  # trimming after deletions at the edges
        while text[s[0]] == " ": s[0] += 1
        while text[s[1] - 1] == " ": s[1] -= 1
    return text, spans

def authored(lang, name="authored"):
    for line in (HERE / f"{name}.{lang}.txt").read_text().splitlines():
        if line.strip():
            i, c, s = line.split("|", 2)
            assert i in INTENTS and c in CATEGORIES, line
            yield i, c, s

FILL = {"P": "place", "L": "time", "A": "age"}
def refill(r, lang, cat, s):
    """Swap the content of place, time and item spans in a hand-written sentence."""
    def sub(m):
        k, t = m[1], m[2]
        if r.random() < .35: return m[0]
        if k == "P":
            if lang == "es":
                first = t.split()[0].lower()
                if first in g_es.F or first.endswith(("a", "ción")): return "{P:<placeF>}"
                return "{P:<placeM>}" if t[0].islower() else "{P:<place0>}"
            if lang == "en": return "{P:<named>}" if t[0].isupper() else "{P:<generic>}"
            return "{P:<place>}"
        if k == "L" and lang in ("ko", "ja"): return "{L:<time>}"
        if k == "L" and re.search(r"ago$|^hace", t): return "{L:<relt>}"
        if k == "L" and re.fullmatch(r"\d\d?:\d\d", t): return "{L:<clock>}"
        if k == "A" and (d := re.search(r"\d+", t)):
            v = int(d[0]); return "{A:" + t.replace(d[0], str(r.randrange(2, 16) if v < 16 else r.randrange(18, 96)), 1) + "}"
        if k == "I" and lang in ("ko", "ja"): return "{I:<item>}" if r.random() < .5 else m[0]
        if k == "I" and lang == "en" and re.search(r"jacket|coat|hat|cap|shirt|pants|hoodie|vest", t): return "{I:<color> <cloth>}"
        return m[0]
    if lang == "ko":  # let the particle follow the new noun
        s = re.sub(r"\}(은|는)(?=\s)", "}(은)", s); s = re.sub(r"\}(이|가)(?=\s)", "}(이)", s)
        s = re.sub(r"\}(을|를)(?=\s)", "}(을)", s); s = re.sub(r"\}(으로|로)(?=\s)", "}(으로)", s); s = re.sub(r"\}(과|와)(?=\s)", "}(과)", s)
    return particles(expand(r, lang, SPAN.sub(sub, s), cat))

def record(lang, intent, cat, text, spans, src):
    return {"lang": lang, "intent": intent, "category": cat, "text": text, "spans": spans, "src": src}

def write(path, rows):
    with open(path, "w") as f:
        for x in rows: f.write(json.dumps(x, ensure_ascii=False) + "\n")

def build(per_lang=36000, reuse=30, seed=7):
    r = random.Random(seed); rows, seen = [], set()
    for lang in GRAMMAR:
        n = 0
        while n < per_lang:
            i, c, s = message(r, lang)
            text, spans = noise(r, lang, *parse(s))
            text2 = text.strip()
            if not text2 or (lang, text2) in seen: n += 0.2; continue
            off = len(text) - len(text.lstrip())
            seen.add((lang, text2)); n += 1
            rows.append(record(lang, i, c, text2, [[a - off, b - off, l] for a, b, l in spans], "generated"))
        for i, c, s in authored(lang):
            for k in range(reuse):
                text, spans = parse(s if k < 3 else refill(r, lang, c, s))
                if k: text, spans = noise(r, lang, text, spans)
                rows.append(record(lang, i, c, text, spans, "authored"))
    r.shuffle(rows)
    return rows

if __name__ == "__main__":
    for name in ("dev", "test"):
        rows = []
        for lang in GRAMMAR:
            for i, c, s in authored(lang, name): rows.append(record(lang, i, c, *parse(s), "authored"))
        write(HERE / f"{name}.jsonl", rows)
    out = Path(sys.argv[1] if len(sys.argv) > 1 else HERE / "train.jsonl")
    rows = build(); write(out, rows)
    print(len(rows), "training rows")
