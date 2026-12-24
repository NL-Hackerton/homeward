"""Rule baseline: keyword rules for intent and category, regular expressions for ages, times and names,
and a longest-match dictionary built from every span string in the training data."""
import collections, json, random, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent / "data"))
import g_en, g_es, g_ja, g_ko

CAT = {  # checked in this order
 "despondent": r"suicid|depress|despondent|goodbye|farewell|end (?:it|his life|her life)|kill (?:him|her)self|hurt (?:him|her)self|self.harm|better off without|can't go on|유서|자살|우울|죽고 싶|극단적|자해|작별|살기 싫|못 살겠|遺書|自殺|うつ|死にたい|自傷|消えたい|別れの|別れを言|生きていけない|suicid|depre|despedid|despidió|quitarse la vida|hacerse daño|no quería vivir|no puede más",
 "autism": r"autis|asperger|asd\b|on the spectrum|자폐|아스퍼거|自閉|アスペルガー|ASD|\btea\b",
 "dementia": r"dement|alzheimer|alzhéimer|memory (?:loss|care|problem)|senil|silver alert|치매|알츠하이머|인지(?:저하|장애)|기억력|認知症|アルツハイマー|徘徊|物忘れ|pérdida de memoria|problemas de memoria",
 "child": r"\b(?:child|kid|kids|boy|boys|girl|toddler|baby|son|daughter|children)\b|아이|꼬마|아들|딸|어린이|아동|초등학생|여아|남아|유치원|아기|애기|子ども|子供|お子さん|男の子|女の子|息子|娘|迷子|幼児|児童|小学生|女児|男児|園児|\b(?:niñ[oa]s?|bebé|hij[oa]|nen[ea]|crío|menor|chico)\b",
 "hunter": r"hunt(?:er|ing)|tree stand|사냥|엽사|수렵|猟|ハンター|狩猟|cazador|cazar|de caza|montería",
 "hiker": r"hik(?:er|ing|e)\b|backpacker|climber|climbing|trekk|trail runner|mountaineer|등산|산행|하산|등반|트레킹|백패킹|登山|ハイカー|ハイキング|クライマー|下山|縦走|トレッキング|トレイルラン|senderis|excursionista|montañer|escalador|alpinista|trekking|corredora? de montaña",
}
NOT_YET = r"not (?:been )?(?:searched|checked|covered|touched|cleared)|haven't|hasn't been|not started|not yet|\byet\b|still need|still needs|nobody has|no one has|has anyone|did anyone|did you|who is|who has|what|when|heading (?:to|back)|on (?:our|the) way|about to|starting|\?$|아직|나요|습니까|어요\?|예정|이동 중|이동합니다|가는 중|시작|필요|안 했|못 갔|못 했|미수색|있어요\?|まだ|未捜索|未着手|ますか|ですか|向かい|向かって|これから|始め|いまから|行きます|予定|できません|aún no|todavía no|sin (?:revisar|empezar)|falta|¿|vamos|empezamos|de camino|nadie ha|no pudimos|no llegamos"
FOUND = r"found (?:him|her|safe|alive|the (?:man|woman|hiker|boy|girl|hunter|kid|child))|has been found|located (?:him|her|the)|is safe|back home|we (?:have|got) (?:him|her)|call (?:it )?off|stand down|^found[.!]|찾았습니다|찾았어요|무사|수색 종료|귀가|구조 완료|발견,? 의식|돌아왔|見つかりました|無事|保護|捜索終了|発見しました|救助|encontrad[oa]|encontramos a|a salvo|sano y salvo|cancelen|ya está en casa|apareció con vida|la tenemos|lo tenemos"
SIGHT = r"\bsaw\b|spotted|sighting|\bseen\b|passed (?:him|her|an?)|witness|reports seeing|met him|caller|camera|목격|봤|만났|지나쳤|찍힘|보입니다|見た|見かけ|目撃|会った|すれ違|見ました|見えます|映って|写って|\bvio\b|\bvi a\b|vieron|avist|se cruzó|testigo|captó|visto a"
REPORT = r"missing|overdue|last seen|gone|disappear|wander|hasn't come|not (?:come )?back|never came|didn't (?:return|come)|lost|실종|안 돌아|없어졌|안 보여|미귀가|미하산|사라|찾습니다|찾고 있|마지막|연락이 안|잃어버|안 와|안 들어|行方不明|いなくな|帰って|戻りません|戻らない|帰りません|探して|捜して|最後|未下山|連絡が取れ|desapar|no ha vuelto|no vuelve|no volvió|no aparece|falta desde|perdid|última vez|no regres|se perdió|retrasad"
CLUE = r"found (?:an?|one|his|her)|\btracks\b|print|glove|\bhat\b|alert|scent|pinged|located an?|발자국|자국|발견(?!\s*(?:없|못|사항))|반응(?! 없| 없음)|주웠|있습니다|足跡|跡|反応(?!なし)|発見(?!なし)|見つけました|落ちて|huella|pisada|encontr(?:é|amos)|marc[óa]|localizamos|hay un|rastro (?:fresco|hacia)"
SEARCHED = r"nothing|no sign|negative|clear|empty|no luck|no trace|complete|searched|no finds|없음|없습니다|없어요|못 찾|완료|이상 없|특이사항|なし|いません|いない|異常なし|見つかりません|完了|終了|nada|ni rastro|negativ|sin (?:novedad|resultado|hallazgo|indicio|huella)|no hay|vací|despejad"

def intent(t, spans=()):
    """Keyword rules first; if none fires, the labels found by the span rules decide."""
    x = t.lower(); kinds = {l for _, _, l in spans}; has = lambda p: re.search(p, x, re.I)
    if has(FOUND): return "found"
    if has(REPORT) and not has(r"^(?:base|본부|本部)"): 
        if not has(SIGHT) or has(r"missing|last seen|실종|행방|行方不明|いなくな|desapar|última vez"): return "report"
    if has(NOT_YET): return "other"
    if has(SIGHT): return "sighting"
    if has(CLUE): return "clue"
    if has(SEARCHED): return "searched"
    if "AGE" in kinds: return "report"
    if "ITEM" in kinds: return "clue"
    if "LAST_SEEN" in kinds and "PLACE" in kinds: return "sighting"
    if "COVERAGE" in kinds: return "searched"
    return "other"

def category(t):
    for c, p in CAT.items():
        if re.search(p, t, re.I): return c
    return "unknown"

W12 = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve"
E12 = "una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce"
CK = r"(?:\d{1,2}(?::\d{2})?\s?(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2}(?:\s?(?:am|pm|hrs))?|\d{4} hrs|(?:half past|quarter to|quarter past) (?:\d+|%s)|noon|midnight|\d{1,2} o'clock)" % W12
DAY = r"(?:yesterday(?: (?:morning|afternoon|evening))?|last night|(?:early )?this (?:morning|afternoon|evening)|(?:mon|tues|wednes|thurs|fri|satur|sun)day(?: (?:morning|night|evening|afternoon))?)"
KD = r"(?:어제|오늘|그저께|엊그제|어젯밤|간밤)(?: ?(?:아침|오전|오후|저녁|새벽|밤|낮|정오))?"
KC = r"(?:(?:오전|오후|아침|저녁|새벽|밤|낮) ?)?(?:\d{1,2}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|열한|열두) ?시(?: ?(?:\d{1,2}분|반))?|\d{1,2}:\d{2}"
JD = r"(?:昨日|昨夜|昨晩|今朝|今日|おととい|ゆうべ|[月火水木金土日]曜日?)(?:の?(?:朝|午前|午後|夕方|夜|昼|正午))?"
JC = r"(?:(?:午前|午後|朝|夜|夕方|深夜)の?)?(?:\d{1,2}|[一二三四五六七八九十]{1,2})時(?:\d{1,2}分|半)?|\d{1,2}:\d{2}"
SD = r"(?:ayer(?: (?:por|en) la (?:mañana|tarde|noche)| al mediodía| a mediodía)?|anoche|anteayer|esta (?:mañana|tarde|noche|madrugada)|el (?:lunes|martes|miércoles|jueves|viernes|sábado|domingo)(?: por la (?:mañana|tarde|noche))?)"
SC = r"(?:(?:sobre|a eso de|poco después de|poco antes de|alrededor de|como a|a) las? (?:\d{1,2}(?::\d{2})?|%s)(?: y (?:media|cuarto|diez)| menos cuarto)?(?: de la (?:mañana|tarde|noche|madrugada))?|\d{1,2}:\d{2}(?: ?(?:am|pm))?|al mediodía|a medianoche)" % E12
RX = {
 "en": [("AGE", r"\b\d{1,2}[- ]?(?:years?[- ]olds?|yr[- ]olds?|y/?o)\b(?: old)?|\b\d{1,2} years old|(?:late|early|mid)[- ]\d0s|\b(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)ies\b"), ("AGE", r"(?:(?<=, )|(?<= is )|(?<=age )|(?<= F)|(?<= M)|(?<=\. )|(?<=\n))\d{1,2}(?=[,.;\n]| and |$)"),
   ("LAST_SEEN", rf"(?:(?:around|about|just after|just before|shortly after) )?(?:{DAY}(?: (?:at|around) {CK})?|{CK}(?: {DAY})?|(?:about |over )?(?:\d+|{W12}|an?|half an|a few|a couple of) (?:hours?|minutes?|mins?|hrs?|days?) ago)"),
   ("PLACE", r"\b(?:Sector|sector|Zone|Area|area|segment|Segment|grid|Highway|Route|County Road|Mount|Mt\.?|Lake|Camp|Unit|Site) (?:[A-Z]\d*|\d+[A-Z]?|[A-Z][a-z]+)\b|\b(?:[A-Z][a-z']+ ){1,2}(?:%s|Lane|Street|Road|Avenue)\b" % "|".join(sorted(set(g_en.G["feat"]))))],
 "ko": [("AGE", r"(?:만 ?)?\d{1,2} ?(?:세|살)|\d0대(?: (?:초반|중반|후반))?|(?:다섯|여섯|일곱|여덟|아홉|네|세|열|열한|열두) 살|\d+개월"),
   ("LAST_SEEN", rf"(?:{KD} ?)?(?:{KC})(?: ?(?:쯤|경|무렵))?|(?:약 )?(?:\d+|한|두|세|네) ?(?:시간|분|일)(?: 반)?(?:쯤)? 전(?:쯤)?|{KD}|정오(?:쯤)?|자정|방금"),
   ("PLACE", r"[가-힣A-Z\d]+(?:%s|번 국도|구역|사거리)(?![가-힣]{3})" % "|".join(sorted(set(g_ko.G["feat"] + g_ko.G["feat2"] + g_ko.G["inst"]) - set("재 산 천 못 들 터 동 항 역 강 교 굴 골 내 숲 벌 봉 늪".split()))) + r"|[가-힣]{2,}(?:산|천|골|봉|숲|늪|재)(?=[ 에으을은이가,.]|$)")],
 "ja": [("AGE", r"約?(?:\d{1,2}|[二三四五六七八九]?十?[一二三四五六七八九]?)(?:歳|才)(?:くらい)?|\d0代(?:前半|後半|半ば)?"),
   ("LAST_SEEN", rf"(?:{JD}の?)?(?:{JC})(?:ごろ|頃|すぎ|過ぎ|くらい)?|約?(?:\d+|[一二三四五六七八九十]+)(?:時間|分|日)(?:半)?(?:ほど|くらい)?前|{JD}|正午(?:ごろ)?|さっき"),
   ("PLACE", r"[一-龯々ァ-ヶーA-Z\d]{1,8}(?:%s|区画|バス停|号)" % "|".join(sorted(set(g_ja.G["feat"] + g_ja.G["feat2"] + g_ja.G["inst"]), key=len, reverse=True)))],
 "es": [("AGE", r"(?:unos |casi )?\d{1,2} (?:años|añitos|meses)|(?<=tiene )\d{1,2}\b|(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta) y (?:tantos|pico)"),
   ("LAST_SEEN", rf"(?:{SD}(?: {SC})?|{SC}|hace (?:como |unas |unos |más de )?(?:\d+|{E12}|media|un par de) ?(?:horas?|minutos?|min|días|h)\b)"),
   ("PLACE", r"\b(?:[Ss]ector|[Zz]ona|[Pp]arcela|[Rr]uta|[Cc]arretera|[Cc]alle|%s) (?:(?:del|de la|de los|de) )?(?:[A-ZÁÉÍÓÚÑ]\w*|\d+)(?: [A-Z]\w+)?" % "|".join(f"[{w[0].upper()}{w[0]}]{w[1:]}" for w in g_es.M + g_es.F + ["pico", "collado", "marisma", "residencia"]))],
}

class Baseline:
    def __init__(self, train):
        count = {l: collections.defaultdict(collections.Counter) for l in RX}
        for r in train:
            for a, b, l in r["spans"]:
                s = r["text"][a:b].lower()
                if len(s) > 1 and not re.search(r"\d", s): count[r["lang"]][s][l] += 1
        self.dict = {}
        for lang, c in count.items():
            words = {s: k.most_common(1)[0][0] for s, k in c.items() if sum(k.values()) >= 3}
            rows = random.Random(0).sample([r for r in train if r["lang"] == lang], 4000)
            hit, all_ = collections.Counter(), collections.Counter()
            for r in rows:
                gold = {(a, b, l) for a, b, l in r["spans"]}
                for a, b, l in self.scan(r["text"], words, lang): s = r["text"][a:b].lower(); all_[s] += 1; hit[s] += (a, b, l) in gold
            self.dict[lang] = {s: l for s, l in words.items() if all_[s] == 0 or hit[s] >= 0.4 * all_[s]}

    @staticmethod
    def scan(t, words, lang):
        x = t.lower(); i = 0; out = []
        if len(x) != len(t): x = t
        spaced = lang in ("en", "es")
        while i < len(x):
            if spaced and i and x[i - 1].isalnum(): i += 1; continue
            for n in range(min(40, len(x) - i), 1, -1):
                if x[i:i + n] in words and not (spaced and i + n < len(x) and x[i + n].isalnum()): out.append((i, i + n, words[x[i:i + n]])); i += n; break
            else: i += 1
        return out

    def read(self, r):
        t, lang, spans = r["text"], r["lang"], []
        def add(a, b, l):
            if a < b and not any(a < q and p < b for p, q, _ in spans): spans.append((a, b, l))
        for l, p in RX[lang]:
            for m in re.finditer(p, t, re.I if l != "PLACE" else 0): add(m.start(), m.end(), l)
        for s in self.scan(t, self.dict[lang], lang): add(*s)
        return intent(t, spans), category(t), spans
