const test = require("node:test");
const assert = require("node:assert");
const agent = require("../services/phoneAgent");
const ui = [{ id: 0, text: "Search", clickable: true, cls: "android.widget.EditText", editable: true }, { id: 1, text: "Facebook", clickable: true, cls: "android.widget.TextView" }];

test("returns one validated action from the model", async () => {
  const ask = async () => ({ answer: '```json\n{"thought":"open search","action":"tap","id":0}\n```' });
  const o = await agent.nextStep({ goal: "facebook kholo", app: "com.android.launcher", ui, history: [] }, ask);
  assert.deepStrictEqual([o.action.action, o.action.id], ["tap", 0]);
});

test("password field or payment app stops the agent (take_over), model is not called", async () => {
  const ask = async () => { throw new Error("must not be called"); };
  let o = await agent.nextStep({ goal: "login", app: "com.x", ui: [{ id: 0, text: "", editable: true, password: true }], history: [] }, ask);
  assert.strictEqual(o.action.action, "take_over");
  o = await agent.nextStep({ goal: "pay", app: "com.phonepe.app", ui, history: [] }, ask);
  assert.strictEqual(o.action.action, "take_over");
});

test("same action three times is a loop; invalid model output falls back to take_over", async () => {
  const h = Array(3).fill({ action: { action: "tap", id: 1 }, result: "ok (screen_unchanged)" });
  const o = await agent.nextStep({ goal: "x", app: "a", ui, history: h }, async () => ({ answer: "{}" }));
  assert.strictEqual(o.stopped, "loop");
  const o2 = await agent.nextStep({ goal: "x", app: "a", ui, history: [] }, async () => ({ answer: "not json" }));
  assert.strictEqual(o2.stopped, "invalid");
});

test("risky tap needs an explicit yes first", async () => {
  const ask = async () => ({ answer: '{"thought":"send the message","action":"tap","id":1}' });
  const o = await agent.nextStep({ goal: "message bhejo", app: "a", ui, history: [] }, ask);
  assert.strictEqual(o.action.action, "needs_confirmation");
});
