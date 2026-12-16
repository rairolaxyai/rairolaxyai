const test = require("node:test");
const assert = require("node:assert");
const { understand } = require("../services/understand");
const lex = require("../shared/lexicon");
const none = async () => { throw new Error("down"); };

test("phone controls are understood as device intents", async () => {
  const cases = [
    ["टॉर्च ऑन करो", "torch", "on"], ["wifi on karo", "wifi", "on"], ["volume badhao", "volume", undefined],
    ["screenshot lo", "screenshot"], ["back jao", "back"], ["hotspot chalu karo", "hotspot", "on"], ["brightness badhao", "brightness"],
  ];
  for (const [t, what, state] of cases) {
    const o = await understand(t, none, { noSpeech: true });
    assert.strictEqual(o.intent.intent, "device", t); assert.strictEqual(o.intent.what, what, t);
    if (state) assert.strictEqual(o.intent.state, state, t);
  }
});

test("misspelt command words are repaired, names and message text are not", async () => {
  assert.strictEqual(lex.correct("instagrm kholo"), "instagram kholo");
  assert.strictEqual(lex.correct("yutube pe gaana chalao"), "youtube pe gaana chalao");
  for (const n of ["mohit", "karan", "shahrukh", "rohit", "pooja"]) assert.strictEqual(lex.correct(n), n);
  assert.strictEqual(lex.correct("papa ko message bhejo ki massege dekho"), "papa ko message bhejo ki massege dekho");
  const o = await understand("mummy ko massege bhejo ki aa jao", none, { noSpeech: true });
  assert.strictEqual(o.intent.intent, "whatsapp_message"); assert.strictEqual(o.intent.text, "aa jao");
});

test("verbs inside the message text do not change the command", async () => {
  const o = await understand("दीदी को संदेश भेजो कि घर आ जाओ", none, { noSpeech: true });
  assert.strictEqual(o.intent.intent, "whatsapp_message"); assert.strictEqual(o.intent.text, "घर आ जाओ");
});
