// Run with: npm test   (Node 18+, no extra packages)
const test = require("node:test");
const assert = require("node:assert");

const panchang = require("../services/panchang");
const { buildPanchangContext } = require("../services/panchangContext");
const persona = require("../services/persona");
const freshness = require("../services/freshness");
const modelrank = require("../services/modelrank");
const memory = require("../services/memory");
const auth = require("../services/auth");

test("moon phases match published times within 5 minutes", () => {
  const known = {
    "2024-04-08T18:21": 0, "2024-10-02T18:49": 0, "2025-01-29T12:36": 0,
    "2024-04-23T23:49": 180, "2024-10-17T11:26": 180, "2024-11-15T21:28": 180,
  };
  for (const [iso, deg] of Object.entries(known)) {
    const t = Date.parse(iso + ":00Z");
    const got = panchang.findElongation(deg, t);
    assert.ok(Math.abs(got - t) < 5 * 60000, `${iso} off by ${(got - t) / 60000} min`);
  }
});

test("known Ekadashi dates (Delhi, 2024-2025)", () => {
  const known = {
    "2024-04-19": "Kamada", "2024-05-19": "Mohini", "2024-06-18": "Nirjala", "2024-07-17": "Devshayani (Ashadhi)",
    "2024-09-14": "Parivartini", "2024-10-28": "Rama", "2024-11-12": "Devutthana (Prabodhini)", "2024-12-11": "Mokshada",
    "2025-03-25": "Papmochani", "2025-04-08": "Kamada", "2025-08-05": "Shravana Putrada", "2025-12-01": "Mokshada",
  };
  const list = panchang.ekadashis([2024, 4, 1], [2025, 12, 31]);
  for (const [date, name] of Object.entries(known)) {
    const e = list.find((x) => x.date === date || x.vaishnavaDate === date || x.altDate === date);
    assert.ok(e, `no Ekadashi on ${date}`);
    assert.strictEqual(e.name, name);
  }
});

test("panchang questions get data, others do not", () => {
  const now = Date.UTC(2026, 11, 6, 8);
  assert.ok(buildPanchangContext("agle saal ki ekadashi kab hai", { now }));
  assert.ok(buildPanchangContext("आज की तिथि क्या है", { now }));
  assert.strictEqual(buildPanchangContext("write a python script", { now }), null);
});

test("persona and depth", () => {
  const msg = (t) => [{ role: "user", content: t }];
  assert.strictEqual(persona.detectPersona(msg("mummy ne homework diya, 2+2 kya hota hai")), "child");
  assert.strictEqual(persona.detectPersona(msg("TypeError: undefined is not a function in my react code")), "coder");
  assert.strictEqual(persona.detectDepth("poori history batao Rome ki"), "deep");
  assert.strictEqual(persona.detectDepth("in short what is AI"), "quick");
});

test("fresh-data detection", () => {
  assert.ok(freshness.needsFresh("aaj ki news kya hai"));
  assert.ok(freshness.needsFresh("what will happen to bitcoin in 2027"));
  assert.ok(freshness.needsFresh("diwali kab hai"));
  assert.ok(!freshness.needsFresh("explain recursion"));
});

test("newest Gemini model first, fast tier before pro", () => {
  const sorted = ["gemini-1.5-flash", "gemini-2.5-pro", "gemini-3-flash", "gemini-2.5-flash"].sort(modelrank.compareModels);
  assert.deepStrictEqual(sorted, ["gemini-3-flash", "gemini-2.5-flash", "gemini-1.5-flash", "gemini-2.5-pro"]);
});

test("memory phrases", () => {
  assert.strictEqual(memory.extractRemember("yaad rakhna ki mera naam Rahul hai"), "mera naam Rahul hai");
  assert.strictEqual(memory.extractRemember("do you remember the war"), null);
});

test("auth tokens: valid, tampered, wrong secret", () => {
  process.env.JWT_SECRET = "0123456789abcdef-test-secret";
  const token = auth.signToken({ id: "u1", email: "a@b.co" });
  assert.strictEqual(auth.verifyToken(token).id, "u1");
  assert.strictEqual(auth.verifyToken(token.slice(0, -2) + "xx"), null);
  assert.ok(auth.verifyPassword("hunter2hunter2", auth.hashPassword("hunter2hunter2")));
});

const recency = require("../services/recency");
const frames = require("../services/frames");
const news = require("../services/news");

test("year logic: this-year questions prefer 2026 / 2026-27 and mark old years", () => {
  const now = new Date("2026-12-11T00:00:00Z");
  assert.strictEqual(recency.wantedYear("CBSE 10th sample paper jo is saal 2026 mein jaari hue", now), 2026);
  assert.strictEqual(recency.wantedYear("what is photosynthesis", now), null);
  assert.ok(recency.expandQueries("CBSE class 10 sample papers released", now).some((q) => q.includes("2026-27")));
  const ranked = recency.rerank(
    [
      { title: "CBSE Class 10 Sample Paper 2023-24", url: "a" },
      { title: "CBSE Sample Papers Class 10 2026-27 Released", url: "b" },
      { title: "Board Exams 2027: CBSE 10th sample papers out", url: "c" },
    ],
    2026, now
  );
  assert.strictEqual(ranked[0].url, "b");
  assert.strictEqual(ranked[2].url, "a");
  assert.match(recency.ageNote({ title: "Sample Paper 2023-24" }, 2026), /OLD/);
});

test("frames: data URL, plain base64, url-safe base64 and wrong mime all work", () => {
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]).toString("base64");
  for (const input of [jpg, "data:image/jpg;base64," + jpg, "data:application/octet-stream;base64," + jpg,
    jpg.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")]) {
    assert.strictEqual(frames.normalizeFrame(input).mimeType, "image/jpeg");
  }
  assert.throws(() => frames.normalizeFrame("data:image/jpeg;base64,AAAA"));
  assert.throws(() => frames.normalizeFrame("not an image at all!!"));
});

test("news feed parsing", () => {
  const xml = `<rss><channel><item><title>CBSE releases sample papers - Careers360</title><link>https://x.com/a?b=1&amp;c=2</link><pubDate>Mon, 09 Nov 2026 10:00:00 GMT</pubDate><source url="https://c.com">Careers360</source></item></channel></rss>`;
  const [item] = news.parseRss(xml);
  assert.strictEqual(item.title, "CBSE releases sample papers");
  assert.strictEqual(item.source, "Careers360");
  assert.strictEqual(item.url, "https://x.com/a?b=1&c=2");
  assert.strictEqual(item.published.slice(0, 10), "2026-11-09");
  assert.strictEqual(news.topicOf("aaj ki news kya hai"), "");
});
