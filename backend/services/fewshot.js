// Retrieves the most similar LABELLED commands (any language) so the model sees real examples before it answers.
// Character 3-grams work for every script (Latin, Devanagari, Arabic, CJK...) with no tokenizer or model download.
const fs = require("fs");
const path = require("path");

let INDEX = null;

function grams(s) {
  const t = " " + String(s || "").toLowerCase().normalize("NFKC").replace(/[\s\p{P}]+/gu, " ").trim() + " ";
  const out = new Map();
  if (t.length < 4) { out.set(t, 1); return out; }
  for (let i = 0; i + 3 <= t.length; i++) { const g = t.slice(i, i + 3); out.set(g, (out.get(g) || 0) + 1); }
  return out;
}

function load(files) {
  const rows = [];
  for (const f of files) {
    try {
      const raw = fs.readFileSync(f, "utf8");
      if (f.endsWith(".json")) rows.push(...JSON.parse(raw));
      else for (const l of raw.split("\n")) { if (l.trim()) { try { rows.push(JSON.parse(l)); } catch { } } }
    } catch { }
  }
  return rows;
}

function build(rows) {
  const df = new Map(), docs = [];
  const seen = new Set();
  for (const r of rows) {
    if (!r || !r.text || !r.intent) continue;
    const key = r.text + "|" + r.intent; if (seen.has(key)) continue; seen.add(key);
    const g = grams(r.text); docs.push({ r, g });
    for (const k of g.keys()) df.set(k, (df.get(k) || 0) + 1);
  }
  const N = docs.length || 1;
  const idf = k => Math.log(1 + N / (1 + (df.get(k) || 0)));
  for (const d of docs) { let n = 0; for (const [k, c] of d.g) n += (c * idf(k)) ** 2; d.norm = Math.sqrt(n) || 1; }
  return { docs, idf, N };
}

function index() {
  if (INDEX) return INDEX;
  const dir = path.join(__dirname, "..", "data");
  INDEX = build(load([path.join(dir, "intent_corpus.jsonl"), path.join(dir, "multilingual_seed.json"), path.join(dir, "heldout_intents.json")].filter(f => !f.endsWith("heldout_intents.json"))));
  return INDEX;
}

// top-k examples, at most `perIntent` per intent so one label cannot crowd out the others
function nearest(text, k = 8, perIntent = 3, idx = index()) {
  const q = grams(text); let qn = 0;
  for (const [g, c] of q) qn += (c * idx.idf(g)) ** 2; qn = Math.sqrt(qn) || 1;
  const scored = [];
  for (const d of idx.docs) {
    let dot = 0;
    for (const [g, c] of q) { const dc = d.g.get(g); if (dc) dot += c * dc * idx.idf(g) ** 2; }
    if (dot > 0) scored.push([dot / (qn * d.norm), d.r]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const out = [], cnt = {};
  for (const [s, r] of scored) {
    if ((cnt[r.intent] || 0) >= perIntent) continue;
    cnt[r.intent] = (cnt[r.intent] || 0) + 1; out.push(Object.assign({ score: +s.toFixed(3) }, r));
    if (out.length >= k) break;
  }
  return out;
}

function block(text, k = 8) {
  return nearest(text, k).map(r => {
    const sl = r.slots || {};
    const o = { intent: r.intent };
    for (const x of ["name", "text", "app", "query"]) if (sl[x]) o[x] = sl[x];
    return `"${String(r.text).replace(/"/g, "'")}" -> ${JSON.stringify(o)}`;
  }).join("\n");
}

module.exports = { nearest, block, grams, build, index };
