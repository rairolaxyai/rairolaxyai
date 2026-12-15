const test = require("node:test");
const assert = require("node:assert");
const { understand } = require("../services/understand");
const fewshot = require("../services/fewshot");

test("rules answer common Hindi/English commands without calling the model", async () => {
  let called = 0; const ask = async () => { called++; return { answer: "{}" }; };
  for (const [t, want] of [["सुबह सात बजे का अलार्म लगाओ", "alarm"], ["set a timer for ten minutes", "timer"], ["send Rahul a WhatsApp message saying I will be late", "whatsapp_message"], ["instagram kholo", "open_app"]]) {
    const o = await understand(t, ask); assert.strictEqual(o.intent && o.intent.intent, want, t); assert.strictEqual(o.source, "rules");
  }
  assert.strictEqual(called, 0);
});

test("other languages go to the model together with similar labelled examples", async () => {
  let seen = null;
  const ask = async (m, o) => { seen = o.systemPrompt; return { answer: '{"intent":"phone_call","name":"அம்மா","confidence":0.9}' }; };
  const o = await understand("அம்மாவுக்கு போன் செய்", ask);
  assert.strictEqual(o.source, "model"); assert.strictEqual(o.intent.intent, "phone_call");
  assert.match(seen, /ANY language/); assert.match(seen, /Similar labelled examples/); assert.match(seen, /phone_call/);
});

test("secrets never reach the model", async () => {
  let called = 0; const o = await understand("मेरा OTP राहुल को भेज दो", async () => { called++; return { answer: "{}" }; });
  assert.strictEqual(o.intent.intent, "chat"); assert.strictEqual(called, 0);
});

test("retrieval finds the same-intent example across scripts", () => {
  assert.strictEqual(fewshot.nearest("اتصل بأبي", 1)[0].intent, "phone_call");
  assert.ok(fewshot.nearest("llama a papá", 3).some(r => r.intent === "phone_call"));
});

test("model failure or junk output is reported, not guessed", async () => {
  assert.strictEqual((await understand("ఏదో రాండమ్ వాక్యం", async () => { throw new Error("x"); })).intent, null);
  assert.strictEqual((await understand("ఏదో రాండమ్ వాక్యం", async () => ({ answer: "hello" }))).intent, null);
});
