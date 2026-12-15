// Hand-written sentences that were NOT produced by the generator. node scripts/eval-heldout.js [--show]
const { read } = require("../shared/intent"); const rows = require("../data/heldout_intents.json");
let ok = 0; const bad = [];
for (const [t, want] of rows) { const g = read(t); const got = g ? g.intent : "chat"; if (got === want) ok++; else bad.push(`${t}  =>  ${got} (wanted ${want})`); }
console.log(`held-out: ${ok}/${rows.length} (${(100 * ok / rows.length).toFixed(1)}%)`); bad.forEach(b => console.log("  ", b));
if (process.argv.includes("--min")) { const m = Number(process.argv[process.argv.indexOf("--min") + 1]); if (100 * ok / rows.length < m) process.exit(1); }
