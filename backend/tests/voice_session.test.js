const test = require("node:test");
const assert = require("node:assert");
const V = require("../services/voiceSession");
const none = async () => { throw new Error("down"); };

test("numbers: digits, grouped digits and spoken digits", () => {
  assert.strictEqual(V.number("98765 43210 dial karo"), "9876543210");
  assert.strictEqual(V.number("nau aath saat chhe paanch char teen do ek zero"), "9876543210");
  assert.strictEqual(V.number("double nau aath saat chhe paanch"), "99876" + "5");
  assert.strictEqual(V.number("instagram kholo"), "");
});

test("dial a number, skip an ad, follow-ups", async () => {
  let o = await V.handle({ session: "t1", text: "dialer par ye number dial karo 98765 43210" }, none);
  assert.deepStrictEqual([o.kind, o.steps[0].action, o.steps[0].args.number], ["act", "dial", "9876543210"]);
  o = await V.handle({ session: "t1", text: "ye ad hata do" }, none);
  assert.strictEqual(o.kind, "agent"); assert.match(o.goal, /Skip/);
  o = await V.handle({ session: "t1", text: "wapas jao" }, none);
  assert.strictEqual(o.steps[0].args.what, "back");
  o = await V.handle({ session: "t1", text: "pause" }, none);
  assert.strictEqual(o.kind, "agent");
});

test("normal commands go through the understanding pipeline; questions stay chat", async () => {
  let o = await V.handle({ session: "t2", text: "instagram kholo" }, none);
  assert.strictEqual(o.kind, "intent"); assert.strictEqual(o.intent.intent, "open_app");
  o = await V.handle({ session: "t2", text: "wifi on karo" }, none);
  assert.strictEqual(o.intent.intent, "device");
  o = await V.handle({ session: "t2", text: "bharat ki rajdhani kya hai" }, none);
  assert.strictEqual(o.kind, "chat");
});
