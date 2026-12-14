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
