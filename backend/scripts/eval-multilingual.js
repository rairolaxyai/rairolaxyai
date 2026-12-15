// Multilingual check on data/multilingual_seed.json (160 hand-written commands, 20 languages, 8 intents).
//   node scripts/eval-multilingual.js            -> rules only (what runs on the phone, no network)
//   GEMINI_API_KEY=... node scripts/eval-multilingual.js --llm   -> rules + few-shot model fallback (live call, needs a key)
const { understand } = require("../services/understand");
const rows = require("../data/multilingual_seed.json");
const useLlm = process.argv.includes("--llm");
async function ask(messages, o) {
  const key = process.env.GEMINI_API_KEY; if (!key) throw new Error("no key");
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=" + key, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: o.systemPrompt }] }, contents: [{ role: "user", parts: [{ text: messages[0].content }] }], generationConfig: { maxOutputTokens: o.maxTokens, temperature: 0 } })
  });
  const j = await r.json(); return { answer: j.candidates?.[0]?.content?.parts?.[0]?.text || "" };
}
(async () => {
  const by = {}; let ok = 0;
  for (const x of rows) {
    const o = await understand(x.text, useLlm ? ask : async () => { throw new Error("off"); });
    const got = o.intent ? o.intent.intent : "chat";
    const b = by[x.lang] = by[x.lang] || [0, 0]; b[1]++; if (got === x.intent) { b[0]++; ok++; }
  }
  for (const k in by) console.log(k.padEnd(4), by[k].join("/"));
  console.log(`${useLlm ? "rules + model" : "rules only"}: ${ok}/${rows.length} (${(100 * ok / rows.length).toFixed(1)}%)`);
})();
