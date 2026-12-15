// Spoken/typed arithmetic -> expression, evaluated by the existing safe evaluator in mathcheck.js (no eval).
const mc = require("./mathcheck");
function evaluate(expr) { const v = mc.evaluate(expr); const n = typeof v === "number" ? v : v && v.value; if (!Number.isFinite(n)) throw new Error("not a number"); return n; }
// Does this sentence look like pure arithmetic? Returns the expression to evaluate or null.
function extract(text) {
  let s = String(text || "").trim().replace(/[?=]+$/, "").replace(/^(?:calculate|calc|compute|hisab|hisaab|kitna hota hai|what is|what's|kya hai|nikalo|nikal do|solve|हिसाब|गणना)\s*/i, "").replace(/\s*(?:kitna hota hai|kitna hoga|kya hoga|कितना होता है|कितना होगा|equals?)$/i, "").trim();
  s = s.replace(/(\d+(?:\.\d+)?)\s*%\s*(?:of|ka|का)\s*(\d+(?:\.\d+)?)/gi, "($1/100*$2)");
  if (!/\d/.test(s) || !/[-+*/^%×÷]|sqrt|\bx\b/i.test(s) || /[a-z]{4,}/i.test(s.replace(/sqrt|round|floor|ceil|min|max|abs|log|ln|of|ka/gi, ""))) return null;
  try { evaluate(s); return s; } catch { return null; }
}
function fmt(v) { return Number.isInteger(v) ? String(v) : String(parseFloat(v.toPrecision(12))); }
module.exports = { evaluate, extract, fmt };
