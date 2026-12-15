const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), path = require("path");
const { read } = require("../shared/intent");
const rows = fs.readFileSync(path.join(__dirname, "..", "data", "intent_corpus.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
test("corpus has thousands of sentences", () => assert.ok(rows.length >= 3000));
test("intent reader accuracy >= 97% over the practice corpus", () => {
  let ok = 0;
  for (const r of rows) { const g = read(r.text); if ((g ? g.intent : "chat") === r.intent) ok++; }
  assert.ok(ok / rows.length >= 0.97, "accuracy " + (100 * ok / rows.length).toFixed(1));
});
test("never turns a secret or emergency into a plain send/call", () => {
  for (const r of rows.filter(x => x.intent === "secret_refuse")) assert.strictEqual(read(r.text).intent, "secret_refuse", r.text);
  for (const r of rows.filter(x => x.intent === "emergency")) assert.strictEqual(read(r.text).intent, "emergency", r.text);
});

test("play-song phrasings seen in real use", () => {
  const q = (x) => { const r = read(x); return r && r.intent + ":" + r.slots.query; };
  assert.equal(q("गाना प्ले ट्रेंडिंग न्यू हिंदी सॉन्ग"), "play_youtube:ट्रेंडिंग न्यू हिंदी सॉन्ग");
  assert.equal(q("gaana play karo kesariya"), "play_youtube:kesariya");
  assert.equal(q("play lofi songs"), "play_youtube:lofi songs");
  assert.equal(q("play tum hi ho on youtube"), "play_youtube:tum hi ho");
  assert.equal(read("mummy ko call karo").intent, "phone_call");
});

test("held-out hand-written sentences", () => {
  const rows = require("../data/heldout_intents.json"); let ok = 0;
  for (const [t, want] of rows) { const g = read(t); if ((g ? g.intent : "chat") === want) ok++; }
  assert.ok(ok / rows.length >= 0.95, "held-out " + ok + "/" + rows.length);
});
test("in-app steps and chains", () => {
  const { readStep, readSteps } = require("../shared/intent");
  assert.deepEqual(readStep("second video play karo").slots, { n: 2 });
  assert.equal(readStep("दूसरी वीडियो चलाओ").op, "nth_video");
  assert.equal(readStep("mummy ko search karo").slots.text, "mummy");
  assert.equal(readStep("hello kaise ho likho").slots.text, "hello kaise ho");
  assert.equal(readStep("send kar do").op, "send");
  const c = readSteps("whatsapp business kholo, mummy ko search karo, pehli chat kholo, likho main aa raha hoon, phir send karo");
  assert.deepEqual(c.map(x => x.intent === "ui_step" ? x.op : x.slots.app), ["whatsapp business", "search", "pick", "write", "send"]);
  assert.equal(readSteps("mummy ko call karo, phir papa ko call karo"), null);      // calls are never chained silently
  assert.equal(readSteps("kal milte hain, theek hai"), null);
});

test("on-screen tap sentences: Nth video with a title, and tap by words", () => {
  const { readStep } = require("../shared/intent");
  const a = readStep("ye second wali jo shahrukh khan ka trailer ki video chal rahi hai us par tap karo");
  assert.strictEqual(a.op, "nth_video"); assert.strictEqual(a.slots.n, 2);
  const b = readStep("ये सेकंड वाली जो शाहरुख खान का ट्रेलर की वीडियो चल रही है उस पर टैप करो");
  assert.strictEqual(b.op, "nth_video"); assert.strictEqual(b.slots.n, 2);
  assert.strictEqual(readStep("King ka trailer par tap karo").op, "tap");
  assert.strictEqual(readStep("तीसरी वीडियो पर क्लिक करो").slots.n, 3);
  assert.strictEqual(readStep("username me abc dalo").op, "fill");
});
