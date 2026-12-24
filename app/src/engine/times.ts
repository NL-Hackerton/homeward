/** Turns spoken times, ages and directions in English, Korean, Japanese and Spanish into values. */

const EN = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const ES = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve".split(" ");
const LATIN = new Map<string, number>([["una", 1], ["un", 1]]);
EN.forEach((w, i) => LATIN.set(w, i));
ES.forEach((w, i) => LATIN.set(w, i));
"twenty thirty forty fifty sixty seventy eighty ninety".split(" ").forEach((w, i) => LATIN.set(w, 20 + 10 * i));
"treinta cuarenta cincuenta sesenta setenta ochenta noventa".split(" ").forEach((w, i) => LATIN.set(w, 30 + 10 * i));
const WORDS = [...LATIN.keys()].sort((a, b) => b.length - a.length).join("|");
const LATIN_NUMBER = new RegExp(`\\b(${WORDS})(?:(?:[ -]| y )(${WORDS}))?\\b`, "g");

const KO_TENS = ["열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
const KO_ONES = [/^(하나|한)$/, /^(둘|두)$/, /^(셋|세)$/, /^(넷|네)$/, /^다섯$/, /^여섯$/, /^일곱$/, /^여덟$/, /^아홉$/];
const KO_NATIVE = /(?<=^|[^가-힣\d]|오전|오후|아침|저녁|새벽|밤|낮)(?<!\d )(열|스물|서른|마흔|쉰|예순|일흔|여든|아흔)?(하나|둘|셋|넷|한|두|세|네|다섯|여섯|일곱|여덟|아홉)?(?=\s?(?:시|살|세(?![가-힣])|분|쯤|정도|이|$))/g;
const DIGIT = "일이삼사오육칠팔구", KANJI = "一二三四五六七八九";
const KO_SINO = /(?<![가-힣])([일이삼사오육칠팔구]?)(십?)([일이삼사오육칠팔구]?)(?=\s?(?:시|분|세|살|일(?!요)|대))/g;
const JA_NUMBER = /([一二三四五六七八九]?)(十?)([一二三四五六七八九]?)(?=時|分|日(?!曜)|歳|才|つ|代|[かヶカケ]月|週|$)/g;

/** Lower case, no Latin accents, number words written as digits. */
function plain(text: string): string {
  const sino = (table: string) => (m: string, a: string, ten: string, b: string) => {
    if (!m) return m;
    if (!ten) return a && b ? m : String(table.indexOf(a || b) + 1);
    return String((a ? table.indexOf(a) + 1 : 1) * 10 + (b ? table.indexOf(b) + 1 : 0));
  };
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase()
    .replace(LATIN_NUMBER, (m, a: string, b?: string) => {
      const x = LATIN.get(a)!;
      if (b === undefined) return String(x);
      const y = LATIN.get(b)!;
      return x >= 20 && x % 10 === 0 && y < 10 ? String(x + y) : m.replace(a, String(x)).replace(new RegExp(`${b}$`), String(y));
    })
    .replace("스무", "스물")
    .replace(KO_NATIVE, (m, ten?: string, one?: string) => (m ? String((ten ? (KO_TENS.indexOf(ten) + 1) * 10 : 0) + (one ? KO_ONES.findIndex((r) => r.test(one)) + 1 : 0)) : m))
    .replace(KO_SINO, sino(DIGIT)).replace(JA_NUMBER, sino(KANJI));
}

type Part = { hour: number; kind: "dawn" | "am" | "noon" | "pm" | "night" | "midnight" };
/** Parts of the day with the hour used when no clock time is given. First match wins. */
const PARTS: [RegExp, number, Part["kind"]][] = [
  [/midnight|자정|한밤|真夜中|夜中|medianoche/, 0, "midnight"],
  [/before (?:dawn|sunrise|first light)|해 ?뜨기 전|동트기 전|夜明け前|日の出前|antes del? amanecer|未明|madrugada/, 5, "dawn"],
  [/\bdawn|sunrise|sun ?up|first light|early (?:this |yesterday )?morning|이른 아침|해 ?뜰|동틀|새벽|早朝|明け方|夜明け|日の出|amanecer|salida del sol|primera hora|manana temprano|temprano/, 6, "dawn"],
  [/mid[- ]?morning|late morning|media manana|오전 (?:늦게|중)|午前中|昼前/, 10, "am"],
  [/before breakfast|朝食前|아침 ?(?:먹기|식사) 전|antes del desayuno/, 7, "am"],
  [/breakfast|朝食|朝ご飯|아침 ?(?:먹|드시|식사)|desayun/, 8, "am"],
  [/before (?:lunch|noon)|점심 ?(?:먹기|식사)? ?전|昼食前|antes de(?: comer|l? almuerzo|l mediodia)/, 11, "am"],
  [/after lunch|점심 ?(?:먹고|식사 후|먹은)|昼食後|(?:despues|luego) de(?: comer|l almuerzo)/, 13, "pm"],
  [/\bnoon|mid-?day|lunch|정오|낮|점심|正午|昼|mediodia|hora de comer|almuerzo/, 12, "noon"],
  [/before (?:dinner|supper)|저녁 ?(?:먹기|식사) 전|夕[食飯]前|antes de(?: cenar| la cena)/, 18, "pm"],
  [/after (?:dinner|supper)|저녁 ?(?:먹고|식사 후|먹은)|夕[食飯](?:後|のあと|の後)|(?:despues|luego) de(?: cenar| la cena)/, 20, "night"],
  [/sun ?set|sun ?down|\bdusk|before dark|twilight|nightfall|해 ?(?:질|지기)|초저녁|日没|日暮れ|日が暮れ|夕暮れ|atardecer|anochecer|caer la noche|puesta de sol/, 18, "pm"],
  [/late (?:in the )?afternoon|늦은 오후|夕方|ultima hora de la tarde/, 17, "pm"],
  [/late (?:last |at )?night|밤 ?늦게|늦은 밤|夜遅く|深夜/, 23, "night"],
  [/evening|dinner|supper|저녁|夕[食飯べ]|今晩|cena/, 19, "night"],
  [/last night|tonight|\bnight|밤|夜|昨晩|ゆうべ|anoche|noche/, 21, "night"],
  [/after school|school let out|하교|放課後|salida de clase/, 15, "pm"],
  [/afternoon|오후|午後|tarde/, 15, "pm"],
  [/this morning|morning|아침|오전|朝|午前|manana/, 9, "am"],
];

const WEEKDAY: RegExp[] = [/\bsun(?:day)?\b|일요일|日曜|domingo/, /\bmon(?:day)?\b|월요일|月曜|lunes/, /\btue(?:s|sday)?\b|화요일|火曜|martes/, /\bwed(?:nesday)?\b|수요일|水曜|miercoles/, /\bthu(?:rs|rsday)?\b|목요일|木曜|jueves/, /\bfri(?:day)?\b|금요일|金曜|viernes/, /\bsat(?:urday)?\b|토요일|土曜|sabado/];

const DAY: [RegExp, number][] = [
  [/day before yesterday|그저께|그제|엊그제|おととい|一昨日|anteayer|antier|antes de ayer/, 2],
  [/two nights ago|2 nights ago|anteanoche|おとといの夜/, 2],
  [/yesterday|어제|어젯|간밤|昨日|きのう|昨夜|昨晩|ゆうべ|昨夕|last (?:night|evening)|\bayer|anoche/, 1],
  [/today|this (?:morning|afternoon|evening)|tonight|오늘|今朝|今日|今夜|今晩|本日|esta (?:manana|tarde|noche|madrugada)|\bhoy\b/, 0],
];

const NOW = /just now|right now|this (?:very |right )?(?:minute|second)|moments? ago|a (?:second|moment) ago|방금|지금|막\b|たった今|ついさっき|^今$|^いま$|ただ今|ahora|ahorita|hace nada|este momento|recien/;
const UNIT = "(hours?|hrs?|h|minutes?|mins?|m|days?|weeks?|시간|분|일|주|時間|分|日|週間|horas?|minutos?|dias?|semanas?)";
const DURATION = new RegExp(`(\\d+(?:\\.\\d+)?)(?:\\s?(?:-|~|to|or|o|、|,)\\s?(\\d+))?\\s?${UNIT}(?![a-z])\\s?(半|반|and (?:a |1 )?half|y media)?`);

export type Parsed = { date: Date; clock: boolean; day: boolean };

function minutesAgo(s: string): number | null {
  if (/half (?:an? |1 )?hour(?! and)|(?<!\d ?)반 ?시간|media hora|半時間/.test(s) && !/\d+ (?:and|y)/.test(s)) return 30;
  if (/(?:an?|1) hour and (?:an?|1) half|1 and (?:an?|1) half hours?|hora y media/.test(s) && !/[2-9] horas? y media/.test(s)) return 90;
  if (/半日/.test(s)) return 720;
  s = s.replace(/\b(?:an?|the last) (?=hour|minute|day|week)/g, "1 ").replace(/(?:a )?couple(?: of)? |(?:1 )?par de /g, "2 ").replace(/(?:a )?few |several |unos (?=min)|unas (?=hor)|몇 ?|数/g, (m) => (/unos|unas/.test(m) && /\d/.test(s) ? "" : "3 "))
    .replace(/이틀/g, "2일").replace(/사흘/g, "3일").replace(/나흘/g, "4일").replace(/2세 ?(?=시간)|두세 ?(?=시간)/g, "2-3").replace(/([一二三四五六七八九])、(?=\d)/g, (_, a: string) => `${KANJI.indexOf(a) + 1}-`)
    .replace(/(\d+) and (?:a |1 )half (hours?|hrs?)/, "$1.5 $2");
  const m = DURATION.exec(s);
  if (!m) return null;
  let n = Number(m[1]);
  if (m[2]) n = (n + Number(m[2])) / 2;
  if (m[4]) n += 0.5;
  const u = m[3];
  if (/^(m|分|분)/.test(u)) {
    const h = /(\d+)\s?(?:hours?|hrs?|h|시간|時間|horas?)/.exec(s);
    return n + (h ? 60 * Number(h[1]) : 0);
  }
  if (/^(d|일|日)/.test(u)) return n * 1440;
  if (/^(w|주|週|s)/.test(u)) return n * 10080;
  const extra = new RegExp(`${m[3]}\\s?(?:and |y )?(\\d+)\\s?(?:min|분|分)`).exec(s);
  return n * 60 + (extra ? Number(extra[1]) : 0);
}

type Clock = { h: number; m: number; mark: "am" | "pm" | null; exact: boolean };

function clockOf(s: string): Clock | null {
  let m: RegExpExecArray | null;
  const mark = /\d\s?a\.?m\b|\d\s?a\b(?! las?)|오전|午前/.test(s) ? "am" : /\d\s?p\.?m\b|\d\s?p\b|오후|午後/.test(s) ? "pm" : null;
  const make = (h: number, min: number, exact = false): Clock | null => {
    if (min < 0) { h = (h + 23) % 24 || 12; min += 60; }
    if (h === 24) h = 0;
    return h > 23 || min > 59 ? null : { h, m: min, mark, exact: exact || h > 12 || h === 0 };
  };
  if ((m = /(half|quarter|\d+)(?: minutes?)? (past|after|to|before|til) (\d{1,2})(?!\d)/.exec(s))) {
    const d = m[1] === "half" ? 30 : m[1] === "quarter" ? 15 : Number(m[1]);
    return make(Number(m[3]), /to|before|til/.test(m[2]) ? -d : d);
  }
  if ((m = /(\d{1,2}) ?시 ?(\d{1,2}) ?분 전/.exec(s)) || (m = /(\d{1,2})時(\d{1,2})分前/.exec(s))) return make(Number(m[1]), -Number(m[2]));
  if ((m = /(\d{1,2}) ?[시時](?![간間]) ?(?:(\d{1,2}) ?[분分]|([반半]))?/.exec(s))) return make(Number(m[1]), m[3] ? 30 : Number(m[2] ?? 0));
  if ((m = /(\d{1,2})[:.h](\d{2})(?!\d)/.exec(s))) return make(Number(m[1]), Number(m[2]), m[1].length === 2 && m[1][0] === "0");
  if ((m = /(?<!\d)([01]\d|2[0-3])([0-5]\d)(?!\d)(?! ?(?:min|m\b))/.exec(s))) return make(Number(m[1]), Number(m[2]), true);
  if ((m = /(?<!\d)(\d{1,2}) (?:y|menos) (media|cuarto|\d{1,2})/.exec(s))) {
    const d = m[2] === "media" ? 30 : m[2] === "cuarto" ? 15 : Number(m[2]);
    return make(Number(m[1]), /menos/.test(m[0]) ? -d : d);
  }
  if ((m = /(?<!\d)(\d{1,2}) (30|15|45|10|20|40|50)(?!\d)/.exec(s))) return make(Number(m[1]), Number(m[2]));
  if ((m = /(?<![\d#])(\d{1,2})(?!\d)/.exec(s))) return make(Number(m[1]), 0);
  return null;
}

/** Local date `back` days before `now` at a clock time. Safe across clock changes. */
const at = (now: Date, back: number, h: number, m: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, h, m);

export function readTime(text: string, now = new Date()): Parsed | null {
  const s = plain(text).replace(/\s+/g, " ").trim();
  if (!s) return null;
  let day: number | null = null, dayText = "";
  for (const [r, n] of DAY) { const m = r.exec(s); if (m) { day = n; dayText = m[0]; break; } }
  let weekday = false;
  if (day === null) {
    const w = WEEKDAY.findIndex((r) => r.test(s));
    if (w >= 0) {
      weekday = true; day = (now.getDay() - w + 7) % 7;
      if (day === 0 && /last|지난|先週|pasado/.test(s)) day = 7;
    }
  }
  // "half past two" and "five fifteen minutes before" are clock times, not durations.
  const clockLike = /\d{4} ?h|[시時](?![간間])|(?:half|quarter|\d+)(?: minutes?)? (?:past|to) \d|\blas? \d/.test(s);
  if (!clockLike || (day === null && /\b(?:ago|hace)\b/.test(s))) {
    const ago = minutesAgo(s);
    if (ago !== null) {
      const rest = s.replace(DURATION, "").replace(/ago|전|前|hace/g, "");
      if (ago % 1440 || !/\d/.test(rest)) return { date: new Date(now.getTime() - ago * 60000), clock: true, day: true };
      day = ago / 1440;
    }
  }
  if (NOW.test(s) && !/\d/.test(s)) return { date: new Date(now), clock: true, day: true };
  let part: Part | null = null;
  for (const [r, hour, kind] of PARTS) if (r.test(s)) { part = { hour, kind }; break; }
  let c = clockOf(weekday || day !== null ? s.replace(dayText, " ") : s);
  if (!c && part === null && day === null) return null;
  if (!c && part === null && day === 0 && !weekday) return null; // "earlier today" fixes nothing

  const back = day ?? 0, night = part?.kind === "night" || part?.kind === "midnight" || part?.kind === "dawn";
  if (!c) {
    const h = part ? part.hour : 12;
    // "last night" at midnight belongs to the date that follows.
    const shift = part?.kind === "midnight" && back > 0 ? back - 1 : back;
    let d = at(now, shift, h, 0);
    if (d > now) d = weekday ? at(now, shift + 7, h, 0) : at(now, shift + 1, h, 0);
    return { date: d, clock: false, day: day !== null };
  }

  let options: number[];
  const { h, m, mark, exact } = c;
  if (h > 12 || (exact && !mark)) options = [h];
  else if (mark) options = [mark === "am" ? h % 12 : (h % 12) + 12];
  else if (part?.kind === "am" || part?.kind === "dawn") options = [part.kind === "am" && h === 12 ? 12 : h % 12];
  else if (part?.kind === "noon") options = [h >= 10 ? h : h + 12];
  else if (part?.kind === "pm") options = [(h % 12) + 12];
  else if (part?.kind === "night") options = [h === 12 ? 0 : h < 5 ? h : h + 12];
  else if (part?.kind === "midnight") options = [h % 12];
  else if (h === 12) options = [12];
  else if (day !== null && day > 0) options = [h < 7 ? h + 12 : h]; // waking hours for a past date
  else options = [h, h + 12];
  // "last night at 2 am" is early today.
  const late = (o: number) => (back > 0 && night && part?.kind !== "dawn" && o < 6 ? back - 1 : back);
  const past = options.map((o) => at(now, late(o), o, m)).map((d) => (d > now ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - (weekday ? 7 : 1), d.getHours(), d.getMinutes()) : d));
  return { date: past.reduce((a, b) => (a > b ? a : b)), clock: true, day: day !== null };
}

/** Last-seen text to a date. A clock time later than now means the day before. Null if it cannot be read. */
export const parseTime = (text: string, now = new Date()): Date | null => readTime(text, now)?.date ?? null;

/** One date from several last-seen spans: a day and a clock time are joined, otherwise the latest is used. */
export function lastSeen(texts: string[], now = new Date()): Date | null {
  const all = texts.map((t) => ({ t, r: readTime(t, now) })).filter((x): x is { t: string; r: Parsed } => x.r !== null);
  if (!all.length) return null;
  const day = all.find((x) => x.r.day && !x.r.clock), clock = all.find((x) => x.r.clock && !x.r.day);
  if (day && clock && all.length === 2) return parseTime(`${day.t} ${clock.t}`, now);
  return all.map((x) => x.r.date).reduce((a, b) => (a > b ? a : b));
}

/** Age in whole years. Decades become their middle: "late 40s" is 48. */
export function parseAge(text: string): number | null {
  const s = plain(text.replace(/\b(twen|thir|for|fif|six|seven|eigh|nine)ties\b/gi, "$1ty s")).replace(/(\d0) ?s\b/, "$1s");
  const m = /\d+/.exec(s);
  if (!m) return null;
  let n = Number(m[0]);
  if (!/歳|才|살|year|ano/.test(s) && /month|개월|[かヶカケ]月|meses|\bmo\b/.test(s)) n = Math.floor(n / 12);
  else if (/^\D*\d0(?:'?s|대|代)| y (?:tantos|pico)|something/.test(s)) n += /early|초반|前半|primeros/.test(s) ? 2 : /late|후반|後半|largos/.test(s) ? 8 : 5;
  return n <= 120 ? n : null;
}

const COMPASS: Record<string, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };

/** Direction of travel in degrees from north. Null for "uphill", "downstream" and similar. */
export function parseHeading(text: string): number | null {
  const s = text.normalize("NFKC").toLowerCase();
  const deg = /(\d{1,3}) ?(?:°|deg|grados|도|度)|(?:bearing|방위|方位|rumbo) ?(\d{1,3})/.exec(s);
  if (deg) { const d = Number(deg[1] ?? deg[2]); return d <= 360 ? d % 360 : null; }
  let l = /^[nsewo]{1,3}$/.test(s) ? s.replace(/o/g, "w") : "";
  if (!l) for (const m of s.matchAll(/north|norte|nord|nor(?=[eo])|south|sur|sud|oeste|west|este|east|북|남|동|서|北|南|東|西/g))
    l += /^(nor|북|北)/.test(m[0]) ? "n" : /^(s[ou]|남|南)/.test(m[0]) ? "s" : /^(oe|w|서|西)/.test(m[0]) ? "w" : "e";
  const pair = (a: string, b: string) => COMPASS[a + b] ?? COMPASS[b + a] ?? null;
  if (l.length === 1) return COMPASS[l];
  if (l.length === 2) return l[0] === l[1] ? COMPASS[l[0]] : pair(l[0], l[1]);
  if (l.length !== 3) return null;
  const inner = pair(l[1], l[2]);
  if (inner === null) return null;
  const turn = ((inner - COMPASS[l[0]] + 540) % 360) - 180;
  return Math.abs(turn) === 45 ? (COMPASS[l[0]] + turn / 2 + 360) % 360 : null;
}
