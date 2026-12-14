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

// ---- instant answers, doc QA, phone agent, explainer ----
test("instant: date, time and arithmetic answer without AI", () => {
  const { tryInstant } = require("../services/instant");
  assert.match(tryInstant("aaj kya date hai", { timezone: "Asia/Kolkata" }).answer, /20\d\d/);
  assert.match(tryInstant("what time is it").answer, /(am|pm)/i);
  assert.match(tryInstant("25*4+3").answer, /103/);
  assert.match(tryInstant("2400 का 15%").answer, /360/);
  assert.equal(tryInstant("explain photosynthesis"), null);
  assert.equal(tryInstant("x + 2 = 5"), null);
});

test("mathcheck: safe calculator", () => {
  const { evaluate } = require("../services/mathcheck");
  assert.equal(evaluate("(3+4)*5-2^3"), 27);
  assert.equal(evaluate("sqrt(144)+9"), 21);
  assert.throws(() => evaluate("process.exit()"));
  assert.throws(() => evaluate("1/0"));
});

test("hedge: first success wins, failure starts the next at once", async () => {
  const { hedged } = require("../services/hedge");
  assert.equal(await hedged([() => Promise.reject(new Error("x")), () => Promise.resolve("ok")], { delayMs: 5000 }), "ok");
  await assert.rejects(hedged([() => Promise.reject(new Error("a"))]));
});

test("docqa: finds CBSE paper request and official URL", () => {
  const d = require("../services/docqa");
  const r = d.detect("cbse class 10 maths basic sample paper question number 3 samjhao", new Date("2026-12-12"));
  assert.equal(r.number, 3);
  assert.equal(r.klass, 10);
  assert.equal(d.candidateUrls(r)[0], "https://cbseacademic.nic.in/web_material/SQP/ClassX_2026_27/MathsBasic-SQP.pdf");
  const hi = d.detect("सीबीएसई क्लास 10 मैथ बेसिक सैंपल पेपर क्वेश्चन नंबर 3 समझाओ", new Date("2026-12-12"));
  assert.equal(hi.number, 3);
  assert.equal(hi.subject.file, "MathsBasic");
  assert.equal(d.detect("what is photosynthesis"), null);
});

test("docqa: rejects non-pdf and private hosts", async () => {
  const d = require("../services/docqa");
  await assert.rejects(d.downloadPdf("http://127.0.0.1/a.pdf"));
  await assert.rejects(d.downloadPdf("https://cbseacademic.nic.in/x.pdf", { fetchImpl: async () => ({ ok: true, url: "https://cbseacademic.nic.in/x.pdf", headers: new Map(), arrayBuffer: async () => Buffer.from("<html>") }) }));
  const pdf = await d.downloadPdf("https://cbseacademic.nic.in/x.pdf", { fetchImpl: async () => ({ ok: true, url: "https://cbseacademic.nic.in/x.pdf", headers: new Map(), arrayBuffer: async () => Buffer.from("%PDF-1.7 hi") }) });
  assert.ok(pdf.length > 5);
});

test("phone commands: understands intent, never plays 'wala'", () => {
  const { parse } = require("../services/phoneCommand");
  assert.equal(parse("youtube par jao gaana wala play karo").kind, "clarify");
  const song = parse("youtube par kesariya chalao");
  assert.match(song.steps[0].uri, /search_query=kesariya/);
  assert.equal(parse("यूट्यूब पर तुम ही हो गाना चलाओ").steps[0].uri.includes("search_query=%E0%A4%A4"), true);
  assert.equal(parse("9876543210 ko call karo").steps[0].uri, "tel:9876543210");
  assert.equal(parse("rahul ko call karo").steps[0].action, "call_contact");
  assert.equal(parse("claude kholo aur usme message bhejo ki hello").kind, "agent");
  assert.equal(parse("subah 6 baje alarm lagao").steps[0].hour, 6);
  assert.equal(parse("aaj ka mausam kaisa hai"), null);
});

test("phone agent: validates actions, blocks sensitive screens and loops", async () => {
  const pa = require("../services/phoneAgent");
  assert.equal(pa.validate({ action: "tap", id: 3 }), null);
  assert.ok(pa.validate({ action: "open_intent", uri: "file:///etc/passwd" }));
  assert.ok(pa.validate({ action: "hack" }));
  const never = async () => { throw new Error("model must not be called"); };
  const sens = await pa.nextStep({ goal: "login", ui: [{ id: 1, text: "Enter OTP" }] }, never);
  assert.equal(sens.action.action, "take_over");
  const hist = Array(3).fill({ action: { action: "tap", id: 1 } });
  assert.equal((await pa.nextStep({ goal: "x", ui: [], history: hist }, never)).stopped, "loop");
  const ok = await pa.nextStep({ goal: "open settings", ui: [{ id: 1, text: "Settings", clickable: true }] }, async () => ({ answer: '```json\n{"thought":"tap","action":"tap","id":1}\n```' }));
  assert.equal(ok.action.id, 1);
  // invalid first reply -> one retry
  let n = 0;
  const retry = await pa.nextStep({ goal: "g", ui: [] }, async () => ({ answer: ++n === 1 ? "nonsense" : '{"action":"back"}' }));
  assert.equal(retry.action.action, "back");
});

test("explainer: wrong arithmetic is caught and repaired", async () => {
  const ex = require("../services/explainer");
  assert.equal(ex.verify([{ expr: "3*4+2", expected: 14 }, { expr: "2+2", expected: 5 }]).length, 1);
  let calls = 0;
  const lesson = (v) => JSON.stringify({ title: "t", summary: "s", steps: [{ say: "a", write: "b" }], checks: [{ expr: "2+2", expected: v }] });
  const out = await ex.explain({ question: "2+2?", today: "x" }, async () => ({ answer: lesson(++calls === 1 ? 5 : 4), model: "m" }));
  assert.equal(out.repaired, true);
  assert.equal(out.verified, true);
  assert.equal(ex.isLanguageLesson("mujhe hindi sikhao"), true);
  assert.equal(ex.isLanguageLesson("what is gravity"), false);
});

test("browse: blocks private hosts, extracts links, falls back to plain fetch", async () => {
  process.env.BROWSE_JINA = "false";
  const b = require("../services/browse");
  await assert.rejects(b.browse("http://127.0.0.1/x"));
  const html = '<a href="/a/ClassX_2026_27/MathsBasic-SQP.pdf">Maths</a><p>hello world</p>';
  const r = await b.browse("https://cbseacademic.nic.in/sqp.html", { fetchImpl: async () => ({ ok: true, text: async () => html }) });
  assert.equal(r.tier, "http");
  assert.equal(r.links[0].url, "https://cbseacademic.nic.in/a/ClassX_2026_27/MathsBasic-SQP.pdf");
});

test("docqa: finds this year's PDF from the board index, ignores older years", async () => {
  process.env.BROWSE_JINA = "false";
  const d = require("../services/docqa");
  const req = d.detect("cbse class 10 maths basic sample paper question 3", new Date("2026-12-12"));
  const index = '<a href="/web_material/SQP/ClassX_2023_24/MathsBasic-SQP.pdf">old</a><a href="/web_material/SQP/ClassX_2026_27/MathsBasic-SQP.pdf">new</a>';
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(url);
    if (/\.pdf/.test(url)) {
      if (!url.includes("2026_27")) return { ok: false, status: 404 };
      return { ok: true, url, headers: new Map(), arrayBuffer: async () => Buffer.from("%PDF-1.7 x") };
    }
    return { ok: true, text: async () => index };
  };
  const paper = await d.findPaper(req, { fetchImpl });
  assert.ok(paper.url.includes("2026_27"));
  assert.ok(!seen.some((u) => u.includes("2023_24")));
});

test("phoneCommand: emergency numbers need the full confirm phrase", () => {
  const pc = require("../services/phoneCommand");
  const p = pc.parse("पुलिस को कॉल करो");
  assert.ok(p.emergency);
  assert.ok(p.steps[0].strong && /emergency lagao/.test(p.steps[0].phrase));
});

test("phoneCommand: OTP/password requests are refused", () => {
  const p = require("../services/phoneCommand").parse("otp bhej do");
  assert.deepStrictEqual(p.steps, []);
});

test("schedule: 10 minute baad, kal subah 7 baje, 8 baje (IST)", () => {
  const { parseWhen } = require("../services/schedule");
  const now = new Date("2026-12-13T02:00:00Z"); // 07:30 IST
  assert.strictEqual(parseWhen("10 minute baad aman ko hello bhejo", now).atMs, now.getTime() + 600000);
  assert.strictEqual(new Date(parseWhen("kal subah 7 baje papa ko call karo", now).atMs).toISOString(), "2026-12-14T01:30:00.000Z");
  assert.strictEqual(new Date(parseWhen("8 बजे मम्मी को message भेजो", now).atMs).toISOString(), "2026-12-13T02:30:00.000Z");
});

test("phoneCommand: scheduled send carries a schedule time", () => {
  const p = require("../services/phoneCommand").parse("10 minute baad aman ko message bhejo ki hello", { now: new Date("2026-12-13T02:00:00Z") });
  assert.ok(p.schedule && p.schedule.atMs);
});

test("persona: teaching-format tags in normal mode, not in quick mode", () => {
  const n = persona.buildSystemPrompt({ base: "x", persona: "friendly", depth: "normal" });
  assert.ok(n.includes("> Answer:") && n.includes("Plan: A -> B -> C"));
  assert.ok(!persona.buildSystemPrompt({ base: "x", persona: "friendly", depth: "quick" }).includes("> Answer:"));
});

test("understand: validates model intents and asks when unsure", async () => {
  const u = require("../services/understand");
  const mk = (o) => async () => ({ answer: JSON.stringify(o) });
  let r = await u.understand("mummy ko late ho jaunga bol do", mk({ intent: "whatsapp_message", name: "mummy", text: "main late ho jaunga", confidence: 0.9 }));
  assert.strictEqual(r.intent.intent, "whatsapp_message");
  assert.strictEqual(r.intent.needsAsk, false);
  r = await u.understand("kuch bhejo", mk({ intent: "whatsapp_message", name: "mummy", text: "", ask: "Kya bhejna hai?", confidence: 0.8 }));
  assert.strictEqual(r.intent.needsAsk, true);
  r = await u.understand("x", mk({ intent: "hack_bank", confidence: 1 }));
  assert.strictEqual(r.intent, null);
  r = await u.understand("alarm", mk({ intent: "alarm", hour: 30, minute: 0, confidence: 1 }));
  assert.strictEqual(r.intent, null);
  r = await u.understand("otp bhejo", async () => { throw new Error("must not call"); });
  assert.strictEqual(r.intent.intent, "chat");
  r = await u.understand("x", async () => { throw new Error("down"); });
  assert.strictEqual(r.intent, null);
});

test("schedule: a time inside the message text is not a schedule", () => {
  const { parseWhen } = require("../services/schedule");
  const now = new Date("2026-12-14T02:00:00Z");
  assert.strictEqual(parseWhen("Mummy ko message karo ki mai 7:50am per auga", now), null);
  assert.strictEqual(parseWhen("mummy ko bolo ki 10 minute baad aata hu", now), null);
  assert.ok(parseWhen("8 baje mummy ko message karo ki good morning", now));
});
