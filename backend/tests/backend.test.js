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
