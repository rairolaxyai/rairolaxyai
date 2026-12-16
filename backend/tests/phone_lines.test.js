const test = require("node:test");
const assert = require("node:assert");
const L = require("../services/phoneLines");
const ui = [{ id: 0, text: "Search", editable: true, clickable: true }, { id: 1, text: "Instagram", clickable: true }, { id: 2, text: "Send", clickable: true }];

test("lenient parser: bullets, fences, smart quotes, tap(#1), prose ignored", () => {
  const r = L.parse("Sure, here is the plan:\n```\n1. tap(#0)\n- type “hello world”\n```", ui);
  assert.deepStrictEqual(r.cmds.map(c => c.cmd), ["tap", "type"]);
  assert.strictEqual(r.cmds[1].text, "hello world");
  assert.ok(r.prose.length >= 1);
});

test("ids from a stale or unknown table are refused; batch ends once the screen changed", () => {
  let r = L.parse("tap #9", ui); assert.strictEqual(r.cmds.length, 0); assert.match(r.dropped[0], /not on screen/);
  r = L.parse('tap #0\ntype "hi"\ntap #1\nback', ui);
  assert.deepStrictEqual(r.cmds.map(c => c.cmd), ["tap", "type"]);
  r = L.parse('launch "Instagram"\nwait 900\nsay "khol diya"\ndone "ho gaya"', ui);
  assert.deepStrictEqual(r.cmds.map(c => c.cmd), ["launch", "wait", "say", "done"]);
});

test("gate: risky tap, call and sms need a yes; bank apps are handed over", () => {
  const sendTap = L.gate(L.parse("tap #2", ui).cmds, { history: [] });
  assert.strictEqual(sendTap[0].cmd, "ask");
  assert.strictEqual(L.gate(L.parse("tap #2", ui).cmds, { history: [{ result: "confirmed" }] })[0].cmd, "tap");
  assert.strictEqual(L.gate([{ cmd: "call", name: "mummy" }], { history: [] })[0].cmd, "ask");
  assert.strictEqual(L.gate([{ cmd: "launch", app: "com.phonepe.app" }], { history: [] })[0].cmd, "takeover");
});

test("nextBatch: several steps from one model call; password screen never reaches the model", async () => {
  const ask = async () => ({ answer: 'launch "Instagram"\nwait 1200\nsay "Instagram khul gaya"' });
  const o = await L.nextBatch({ goal: "instagram kholo", app: "launcher", ui, history: [] }, ask);
  assert.strictEqual(o.commands.length, 3);
  const bad = async () => { throw new Error("no model"); };
  const p = await L.nextBatch({ goal: "login", app: "x", ui: [{ id: 0, password: true }], history: [] }, bad);
  assert.strictEqual(p.commands[0].cmd, "takeover");
});
