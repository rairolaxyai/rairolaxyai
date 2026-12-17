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
  o = await V.handle({ session: "t2", text: "volume badhao" }, none);
  assert.strictEqual(o.intent.intent, "device");
  o = await V.handle({ session: "t2", text: "bharat ki rajdhani kya hai" }, none);
  assert.strictEqual(o.kind, "chat");
});

test("bluetooth/wifi/data etc. become quick-settings tile jobs, not just 'open settings'", async () => {
  for (const [t, tile] of [["bluetooth on karo", /Bluetooth/], ["वाईफाई बंद करो", /Wi-Fi/], ["dark mode on karo", /Dark/], ["internet chalu karo", /Mobile data/]]) {
    const o = await V.handle({ session: "t3", text: t }, none);
    assert.strictEqual(o.kind, "act", t); assert.strictEqual(o.steps[0].args.what, "notifications");
    assert.strictEqual(o.then.kind, "agent"); assert.match(o.then.goal, tile);
  }
  const off = await V.handle({ session: "t3", text: "bluetooth band karo" }, none);
  assert.match(off.then.goal, /make it OFF/);
});

test("reels: scroll, next, N reels, keep watching", async () => {
  let o = await V.handle({ session: "r1", text: "reel scroll karo" }, none);
  assert.deepStrictEqual([o.kind, o.steps.length, o.steps[0].action, o.steps[0].args.dir], ["act", 1, "scroll", "down"]);
  o = await V.handle({ session: "r1", text: "5 reels scroll karo" }, none);
  assert.strictEqual(o.steps.filter(x => x.action === "scroll").length, 5); assert.ok(o.stoppable);
  for (const t of ["अगली रील दिखाओ", "agli reel", "next short", "reel dekhte raho"]) assert.strictEqual((await V.handle({ session: "r1", text: t }, none)).kind, "act", t);
  o = await V.handle({ session: "r1", text: "reel like karo" }, none);
  assert.notStrictEqual(o.steps && o.steps[0] && o.steps[0].action, "scroll");
});

test("unknown screen verbs go to the screen agent; questions never do", async () => {
  let o = await V.handle({ session: "g1", text: "is post ko like karo aur follow kar do" }, none);
  assert.strictEqual(o.kind, "agent");
  o = await V.handle({ session: "g1", text: "download kaise karte hain" }, none);
  assert.strictEqual(o.kind, "chat");
  o = await V.handle({ session: "g1", text: "mujhe ek joke sunao" }, none);
  assert.strictEqual(o.kind, "chat");
});
