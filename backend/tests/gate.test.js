const test = require("node:test");
const assert = require("node:assert");
const gate = require("../services/gate");
const V = require("../services/voiceSession");
const none = async () => { throw new Error("down"); };

test("gate: talk stays talk, commands are recognised even with new wording", () => {
  for (const t of ["tum kaun ho", "bharat ki rajdhani kya hai", "mujhe neend aa rahi hai", "ek kahani sunao", "kya haal hai bhai", "photosynthesis kya hota hai"]) assert.strictEqual(gate.classify(t).command, false, t);
  for (const t of ["bluetooth chalu kar do yaar", "आवाज़ कम करो", "5 reels scroll karo", "rahul ko call karo"]) assert.strictEqual(gate.classify(t).command, true, t);
});

test("voice session: a command nobody wrote a rule for is confirmed instead of being chatted away", async () => {
  const o = await V.handle({ session: "gt", text: "ye reels agli dikhao yaar" }, none);
  assert.notStrictEqual(o.kind, "chat");
  assert.strictEqual((await V.handle({ session: "gt", text: "ek joke sunao" }, none)).kind, "chat");
});
