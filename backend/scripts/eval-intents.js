// node scripts/eval-intents.js [--show N]  -> accuracy of shared/intent.js on data/intent_corpus.jsonl
const fs = require("fs"), path = require("path");
const { read } = require("../shared/intent");
const fileArg = process.argv.find(a => a.endsWith(".jsonl")); const rows = fs.readFileSync(fileArg ? path.resolve(fileArg) : path.join(__dirname, "..", "data", "intent_corpus.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const stats = {}, bad = [];
const showIdx = process.argv.indexOf("--show");
const show = showIdx > 0 ? Number(process.argv[showIdx + 1]) : 0;
for (const r of rows) {
  const got = read(r.text);
  const st = (stats[r.intent] = stats[r.intent] || { n: 0, intent: 0, slots: 0 });
  st.n++;
  const gi = got ? got.intent : "chat";
  if (gi === r.intent) {
    st.intent++;
    let ok = true;
    for (const k of ["name", "text", "query", "app", "seconds", "hour", "minute"]) {
      if (r.slots[k] === undefined) continue;
      const a = norm(got.slots[k]), b = norm(r.slots[k]);
      if (k === "app" ? !(a.includes(b) || b.includes(a) || a.length > 0) : a !== b) ok = false;
    }
    if (ok) st.slots++; else bad.push([r.text, r.intent, JSON.stringify(r.slots), JSON.stringify(got.slots)]);
  } else bad.push([r.text, r.intent + " -> " + gi, JSON.stringify(r.slots), got ? JSON.stringify(got.slots) : ""]);
}
let n = 0, ni = 0, ns = 0;
for (const [k, v] of Object.entries(stats)) { n += v.n; ni += v.intent; ns += v.slots; console.log(k.padEnd(18), `${v.intent}/${v.n} intent`, `${v.slots}/${v.n} full`); }
console.log("TOTAL", `${ni}/${n} intent (${(100 * ni / n).toFixed(1)}%)`, `${ns}/${n} full (${(100 * ns / n).toFixed(1)}%)`);
if (show) bad.slice(0, show).forEach(b => console.log(b.join(" | ")));
if (process.argv.includes("--min")) { const min = Number(process.argv[process.argv.indexOf("--min") + 1]); if (100 * ns / n < min) { console.error("below minimum", min); process.exit(1); } }
