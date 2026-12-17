// "Is this a command or just talk?" - a small trained model (scripts/train-gate.js). It only decides the KIND of sentence.
const fs = require("fs"), zlib = require("zlib"), path = require("path");
let M = null, tried = false;
function model() {
  if (M || tried) return M; tried = true;
  try { M = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, "..", "data", "gate_model.json.gz")))); } catch (e) { M = null; }
  return M;
}
function classify(text) {
  const m = model(); if (!m) return { intent: "chat", p: 0, command: false };
  const { predict } = require("../scripts/train-gate");
  const r = predict(m, String(text || "").slice(0, 300));
  return { intent: r.intent, p: r.p, command: r.intent !== "chat" && r.intent !== "other" && r.p >= 0.9 };
}
module.exports = { classify };
