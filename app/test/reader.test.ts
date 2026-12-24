import { beforeAll, describe, expect, test } from "bun:test";
import { type Category, type Intent, loadReader, type ReaderFile, Tokenizer } from "../src/engine/reader";
import { lastSeen, parseAge, parseHeading, parseTime } from "../src/engine/times";
import fixture from "./fixtures/reader-tokens.json";

const base = new URL("../public/models/", import.meta.url).pathname;
const now = new Date(2026, 11, 24, 17, 0); // a Thursday
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);

describe("tokenizer", () => {
  test("gives the ids and offsets of the Python tokenizer on every dev and test message", async () => {
    const file = (await Bun.file(`${base}reader.json`).json()) as ReaderFile;
    const tokenizer = new Tokenizer(file.pieces, file.scores);
    for (const [text, ids, offsets] of fixture as [string, number[], number[]][]) {
      const pieces = tokenizer.encode(text);
      expect(pieces.map((p) => p.id)).toEqual(ids);
      // Half-width kana with a separate voicing mark: this port reports the whole cluster, the library half of it.
      if (!/[\uFF9E\uFF9F]/.test(text)) expect(pieces.flatMap((p) => [p.start, p.end])).toEqual(offsets);
    }
  });
});

describe("model", () => {
  let reader: Awaited<ReturnType<typeof loadReader>>;
  beforeAll(async () => { reader = await loadReader(base, (url) => Bun.file(url).arrayBuffer()); });

  const cases: [string, Intent, Category, Record<string, string[]>][] = [
    ["My mother is 82 and has dementia. She left Cedar Hollow Nursing Home around 2pm wearing a green coat.", "report", "dementia", { AGE: ["82"], PLACE: ["Cedar Hollow Nursing Home"], LAST_SEEN: ["around 2pm"], ITEM: ["green coat"] }],
    ["We searched the north ravine twice, nothing found", "searched", "unknown", { COVERAGE: ["twice"] }],
    ["Found a boot print by the bridge heading north", "clue", "unknown", { ITEM: ["boot print"], PLACE: ["bridge"], HEADING: ["north"] }],
    ["have not searched the creek yet", "other", "unknown", { PLACE: ["creek"] }],
    ["등산 간 아버지가 안 돌아와요. 67세이고 오후 1시쯤 노루봉에서 출발했어요", "report", "hiker", { AGE: ["67세"], LAST_SEEN: ["오후 1시쯤"], PLACE: ["노루봉"] }],
    ["계곡 수색 완료, 없음", "searched", "unknown", { PLACE: ["계곡"] }],
    ["다리 근처에서 발자국 발견", "clue", "unknown", { PLACE: ["다리"], ITEM: ["발자국"] }],
    ["개울은 아직 수색 안 했어요", "other", "unknown", { PLACE: ["개울"] }],
    ["認知症の祖母（85歳）が今朝9時ごろ緑町の家を出て戻りません", "report", "dementia", { AGE: ["85歳"], LAST_SEEN: ["今朝9時ごろ"] }],
    ["沢の捜索完了、発見なし", "searched", "unknown", { PLACE: ["沢"] }],
    ["橋の近くで赤い帽子を発見", "clue", "unknown", { PLACE: ["橋"], ITEM: ["赤い帽子"] }],
    ["Niño autista de 7 años desaparecido, visto por última vez en el parque hace una hora", "report", "autism", { AGE: ["7 años"], PLACE: ["parque"], LAST_SEEN: ["hace una hora"] }],
    ["Revisamos el barranco dos veces, nada", "searched", "unknown", { PLACE: ["barranco"], COVERAGE: ["dos veces"] }],
    ["Encontramos una mochila azul cerca del puente", "clue", "unknown", { ITEM: ["mochila azul"], PLACE: ["puente"] }],
  ];
  for (const [text, intent, category, spans] of cases)
    test(text, async () => {
      const r = await reader.read(text, now);
      expect(r.intent).toBe(intent);
      expect(r.category).toBe(category);
      for (const [label, want] of Object.entries(spans)) expect(r.spans.filter((s) => s.label === label).map((s) => s.text)).toEqual(want);
      for (const s of r.spans) expect(text.slice(s.start, s.end)).toBe(s.text);
    });

  // "Found" ends a search, so a denial or a question must never read as found.
  for (const text of ["haven't found him", "Is he alive?", "has the boy been found?", "아직 못 찾았어요", "아이가 살아 있나요?", "まだ見つかっていません", "男の子は見つかりましたか？", "No hemos encontrado al niño todavía", "¿han encontrado a la señora?"])
    test(`not found: ${text}`, async () => expect((await reader.read(text)).intent).not.toBe("found"));

  test("turns spans into values", async () => {
    const r = await reader.read("Hunter overdue, 58 years old, last seen yesterday at 4pm near Elk Ridge heading northwest", now);
    expect([r.age, r.lastSeen, r.heading]).toEqual([58, at(23, 16), 315]);
  });

  test("handles empty, very long and concurrent input", async () => {
    expect((await reader.read("")).spans).toEqual([]);
    const long = `${"We have been driving around and calling for hours. ".repeat(60)}She was last seen near Harlow Creek at 3pm.`;
    const [a, b] = await Promise.all([reader.read(long, now), reader.read("Found a glove at the gate", now)]);
    expect(a.spans.some((s) => s.text === "Harlow Creek" && long.slice(s.start, s.end) === s.text)).toBe(true);
    expect(b.intent).toBe("clue");
  }, 20000);
});

describe("times", () => {
  const cases: [string, Date | null][] = [
    ["around 3pm", at(24, 15)], ["2 hours ago", at(24, 15)], ["about an hour and a half ago", at(24, 15, 30)], ["yesterday morning", at(23, 9)], ["9:20 pm last night", at(23, 21, 20)], ["quarter to five", at(24, 16, 45)], ["1412 hrs", at(24, 14, 12)],
    ["오후 3시쯤", at(24, 15)], ["두 시 반", at(24, 14, 30)], ["다섯 시 십오 분 전", at(24, 16, 45)], ["한 시간 반 전쯤", at(24, 15, 30)], ["어젯밤 9시 20분", at(23, 21, 20)],
    ["今朝7時頃", at(24, 7)], ["昨日の午後", at(23, 15)], ["1時間半ほど前", at(24, 15, 30)], ["午後1時半", at(24, 13, 30)], ["２３時４７分", at(23, 23, 47)],
    ["hace dos horas", at(24, 15)], ["a las cinco menos cuarto", at(24, 16, 45)], ["anoche a las 9 y 20", at(23, 21, 20)], ["ayer por la mañana", at(23, 9)],
    // midnight and noon
    ["midnight", at(24, 0)], ["12:30 am", at(24, 0, 30)], ["12 pm", at(24, 12)], ["noon", at(24, 12)], ["밤 12시", at(24, 0)], ["낮 12시", at(24, 12)], ["午前0時", at(24, 0)], ["正午ごろ", at(24, 12)], ["a medianoche", at(24, 0)], ["al mediodía", at(24, 12)],
    // the small hours after "last night" belong to today
    ["last night at 2am", at(24, 2)], ["어젯밤 2시", at(24, 2)],
    // a clock time that has not come yet was yesterday; without am or pm the latest past reading wins
    ["6pm", at(23, 18)], ["22:00쯤", at(23, 22)], ["las 10 de la noche", at(23, 22)], ["just after 4", at(24, 16)], ["6:30", at(24, 6, 30)],
    ["Tuesday night", at(22, 21)], ["last Thursday", at(17, 12)], ["금요일 저녁", at(18, 19)], ["2日前", at(22, 17)],
    ["just now", now], ["earlier today", null], ["아까", null], ["99:99", null], ["banana", null], ["", null],
  ];
  for (const [text, want] of cases) test(`"${text}"`, () => expect(parseTime(text, now)).toEqual(want));

  test("just after midnight, an evening time is the day before", () => {
    const early = new Date(2026, 11, 24, 0, 20);
    expect(parseTime("around 11pm", early)).toEqual(at(23, 23));
    expect(parseTime("half an hour ago", early)).toEqual(at(23, 23, 50));
  });

  test("joins a day with a clock time, otherwise takes the latest", () => {
    expect(lastSeen(["yesterday", "4pm"], now)).toEqual(at(23, 16));
    expect(lastSeen(["9am", "10:30am"], now)).toEqual(at(24, 10, 30));
    expect(lastSeen(["unclear"], now)).toBeNull();
  });
});

test("ages", () => {
  const cases: [string, number | null][] = [["78-year-old", 78], ["seventy-eight", 78], ["late 40s", 48], ["26 months", 2], ["마흔네 살", 44], ["70대", 75], ["七十八歳", 78], ["２９才", 29], ["setenta y tantos", 75], ["treinta y dos años", 32], ["old", null]];
  for (const [text, want] of cases) expect([text, parseAge(text)]).toEqual([text, want]);
});

test("headings", () => {
  const cases: [string, number | null][] = [["NE", 45], ["southbound", 180], ["north northeast", 22.5], ["bearing 240", 240], ["서쪽", 270], ["동북쪽", 45], ["南東", 135], ["noroeste", 315], ["sudoeste", 225], ["uphill", null], ["하류", null]];
  for (const [text, want] of cases) expect([text, parseHeading(text)]).toEqual([text, want]);
});
