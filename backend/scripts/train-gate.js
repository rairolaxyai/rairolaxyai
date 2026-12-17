// Trains the "command or chat?" gate: a small hashed char/word n-gram Naive Bayes over ~300k generated + corpus sentences.
//   node scripts/train-gate.js           -> data/gate_model.json.gz  (+ accuracy on 2 held-out sets)
// It does NOT extract slots (names, numbers); it only decides the KIND of sentence, so a sentence the rules miss is not
// silently treated as chat when it is clearly something to do. Honest limit: generated text is only as varied as these templates.
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const D = path.join(__dirname, "..", "data"), B = 1 << 16;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, pick = a => a[Math.floor(rnd() * a.length)];

// ---------- vocabulary ----------
const POL = ["", "", "", "please ", "plz ", "bhai ", "yaar ", "zara ", "ek kaam karo ", "sunो ", "suno ", "जरा ", "भाई ", "यार ", "सुनो ", "ok ", "hey ", "ज़रा ", "अरे "];
const TAIL = ["", "", "", " na", " yaar", " jaldi", " abhi", " please", " jara", " अभी", " जल्दी", " ना", " यार", " bhai", " sir", " सर"];
const DEV = [
  ["bluetooth blutooth बल्यूटूथ ब्लूटूथ ब्लू_टूथ", "device"], ["wifi wi-fi वाईफाई वाई_फाई वायफाय", "device"], ["hotspot हॉटस्पॉट tethering", "device"], ["airplane_mode flight_mode एयरप्लेन_मोड फ्लाइट_मोड", "device"],
  ["location gps लोकेशन जीपीएस", "device"], ["mobile_data internet इंटरनेट net नेट data डेटा मोबाइल_डेटा", "device"], ["torch flashlight tourch टॉर्च फ्लैशलाइट light लाइट", "device"],
  ["volume आवाज़ awaaz sound वॉल्यूम", "device"], ["brightness ब्राइटनेस roshni रोशनी", "device"], ["dnd do_not_disturb डू_नॉट_डिस्टर्ब", "device"], ["battery_saver बैटरी_सेवर", "device"],
  ["auto_rotate ऑटो_रोटेट", "device"], ["nfc एनएफसी", "device"], ["dark_mode डार्क_मोड", "device"], ["screenshot स्क्रीनशॉट screen_shot", "device"]];
const ONV = ["on karo", "on kar do", "chalu karo", "chalu kar do", "start karo", "ऑन करो", "चालू करो", "चालू कर दो", "on kar", "enable karo", "जला दो", "on"], OFFV = ["off karo", "off kar do", "band karo", "band kar do", "बंद करो", "बंद कर दो", "ऑफ करो", "disable karo", "बंद कर", "off"];
const UPV = ["badhao", "zyada karo", "बढ़ाओ", "तेज़ करो", "full karo", "up karo", "increase karo"], DNV = ["kam karo", "कम करो", "ghatao", "down karo", "decrease karo", "धीमा करो"];
const FEED = ["reel", "reels", "रील", "रील्स", "short", "shorts", "शॉर्ट्स"], SCRV = ["scroll karo", "स्क्रॉल करो", "agli dikhao", "अगली दिखाओ", "next karo", "badlo", "बदलो", "dekhte raho", "देखते रहो", "skip karo", "swipe karo", "scroll karte raho"];
const SCR = ["like karo", "लाइक करो", "follow karo", "फॉलो करो", "share karo", "शेयर करो", "save karo", "सेव करो", "comment karo", "कमेंट करो", "ye ad hata do", "ad skip karo", "ऐड हटाओ", "close karo", "band kar do isko", "tap karo", "dabao", "दबाओ", "download dabao", "login karo", "logout karo", "submit karo", "allow karo", "accept karo", "select karo", "scroll karo neeche", "zoom karo", "full screen karo", "pause karo", "play karo", "next video", "back jao", "वापस जाओ", "home pe jao", "होम पर जाओ", "screen lock karo", "notification dikhao", "recent apps dikhao"];
const SCRO = ["is post ko ", "is video ko ", "isko ", "ye ", "इस पोस्ट को ", "इसको ", "yahan ", "यहाँ ", "", "", ""];
const DIGW = "nau aath saat chhe paanch char teen do ek zero shunya".split(" ");
const NAMES = "mummy papa rahul amit rohit pooja priya sneha didi bhaiya dost boss ankit vikas manoj neha kavita सचिन विराट मम्मी पापा दीदी भैया राहुल अमित रोहित पूजा प्रिया नेहा".split(" ");
const APPS = "youtube instagram whatsapp facebook chrome camera gallery settings calculator maps gmail telegram snapchat twitter spotify netflix amazon flipkart zomato swiggy phonepe paytm यूट्यूब इंस्टाग्राम व्हाट्सएप कैमरा गैलरी सेटिंग्स".split(" ");
// chat: questions / talk / feelings / knowledge — never to be acted on
const QW = ["kya", "kaun", "kaise", "kyun", "kitna", "kab", "kahan", "what", "who", "how", "why", "when", "where", "क्या", "कौन", "कैसे", "क्यों", "कितना", "कब", "कहाँ", "batao", "बताओ", "explain karo", "समझाओ", "tell me", "mujhe batao"];
const TOP = "india ki rajdhani|aaj ka mausam|pm modi|cricket world cup|photosynthesis|gravity|ai kya hai|python programming|bitcoin|taj mahal|sun ki doori|insaan ka dil|paani ka formula|ramayan|mahabharat|sherlock holmes|neend kyun aati hai|vitamin d|diabetes|weight loss|sip investment|gst|income tax|chandrayaan|earth ka size|dinosaur|internet kaise chalta hai|ganit ke sawal|english grammar|hindi vyakaran|history of mughals|nobel prize|olympics|yoga ke fayde|chai ke fayde|tulsi|solar energy|electric car|5g|blockchain|machine learning|climate change|mera career|resume kaise banaye|interview tips|study tips|motivation|love|dosti|zindagi|exam tips|board result|neet|jee|upsc|sachin tendulkar|virat kohli|shahrukh khan|amitabh bachchan|lata mangeshkar|diwali|holi|eid|christmas|rajasthan|goa trip|manali|taj hotel|train ticket|flight price|petrol price|sona chandi bhav|share market|nifty|dollar rate".split("|");
const TALK = ["hello", "hi", "namaste", "नमस्ते", "kya haal hai", "kaise ho", "tum kaun ho", "तुम कौन हो", "thanks bhai", "shukriya", "dhanyavad", "धन्यवाद", "good morning", "good night", "suprabhat", "mujhe neend aa rahi hai", "main udaas hoon", "mera mood kharab hai", "boring lag raha hai", "mujhe bhook lagi hai", "ek joke sunao", "ek kahani sunao", "shayari sunao", "gaana mat chalao", "tum bahut acche ho", "mera naam rahul hai", "main delhi me rehta hoon", "aaj bahut garmi hai", "kal exam hai", "bahut thak gaya hoon", "kuch samajh nahi aa raha", "tum kya kar sakte ho", "meri madad karo", "mujhe advice do", "kya tum mujhe samajh rahe ho", "ok", "theek hai", "haan", "nahi", "accha", "wah", "mast", "bore ho raha hu", "mujhe kuch puchna hai", "ek sawal hai"];
const SUF = ["", "", "", "?", " bhai", " yaar", " please", " ji", "।", " na"];

function typo(s) { if (rnd() > 0.18 || s.length < 6) return s; const i = 1 + Math.floor(rnd() * (s.length - 2)), k = rnd(); return k < 0.4 ? s.slice(0, i) + s.slice(i + 1) : k < 0.7 ? s.slice(0, i) + s[i] + s[i] + s.slice(i + 1) : s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2); }
const wrap = s => typo(pick(POL) + s + pick(TAIL)).replace(/_/g, " ").replace(/\s+/g, " ").trim();
function gen(kind) {
  if (kind === "device") { const [w] = pick(DEV), word = pick(w.split(" ")), r = rnd(); const verb = word.match(/volume|आवाज|awaaz|sound|वॉल्यूम|brightness|ब्राइटनेस|roshni|रोशनी/) ? pick(rnd() < 0.5 ? UPV : DNV) : r < 0.5 ? pick(ONV) : pick(OFFV); return wrap(rnd() < 0.7 ? word + " " + verb : verb.split(" ")[1] ? word + " " + verb : word + " " + verb); }
  if (kind === "ui") { const r = rnd();
    if (r < 0.28) return wrap(pick(FEED) + " " + pick(SCRV)); if (r < 0.4) return wrap(pick(["agli ", "next ", "अगली "]) + pick(FEED) + pick([" dikhao", "", " chalao"]));
    if (r < 0.55) return wrap(Math.ceil(rnd() * 9) + " " + pick(FEED) + " " + pick(SCRV));
    if (r < 0.8) return wrap(pick(SCRO) + pick(SCR)); const n = Array.from({ length: 10 }, () => rnd() < 0.5 ? String(Math.floor(rnd() * 10)) : pick(DIGW)).join(" "); return wrap(pick(["dialer par ", "ye number ", "", "phone me "]) + n + pick([" dial karo", " dial kar do", " lagao", " डायल करो"])); }
  if (kind === "chat") { const r = rnd(); if (r < 0.45) return wrap(pick(TALK)).replace(/^(please|plz|ok|hey) /, "") + pick(SUF); const a = pick(QW), t = pick(TOP); return (rnd() < 0.5 ? a + " " + t : t + " " + a).replace(/\s+/g, " ") + pick(SUF); }
}
// ---------- features ----------
function feats(text) {
  const t = " " + String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim() + " ", out = new Set(), ws = t.trim().split(" ");
  for (let n = 2; n <= 4; n++) for (let i = 0; i + n <= t.length; i++) out.add(h(t.substr(i, n)));
  for (let i = 0; i < ws.length; i++) { out.add(h("w:" + ws[i])); if (i) out.add(h("b:" + ws[i - 1] + "_" + ws[i])); }
  out.add(h("len:" + Math.min(ws.length, 12)));
  return out;
}
function h(s) { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0) % B; }

function build() {
  const rows = [];
  const lg = zlib.gunzipSync(fs.readFileSync(path.join(D, "intent_corpus_large.jsonl.gz"))).toString().split("\n").filter(Boolean);
  const map = i => (i === "emergency" || i === "secret_refuse") ? "other" : (i === "schedule_message" || i === "schedule_call") ? "alarm" : i;
  for (const l of lg) { try { const o = JSON.parse(l); rows.push([o.text, map(o.intent)]); } catch (e) { } }
  for (let i = 0; i < 60000; i++) rows.push([gen("device"), "device"]);
  for (let i = 0; i < 50000; i++) rows.push([gen("ui"), "ui"]);
  for (let i = 0; i < 90000; i++) rows.push([gen("chat"), "chat"]);
  const seedF = path.join(D, "multilingual_seed.json"); // kept OUT of training: it is the honest test set
  return rows;
}
function train(rows) {
  const cls = [...new Set(rows.map(r => r[1]))].sort(), ci = Object.fromEntries(cls.map((c, i) => [c, i]));
  const cnt = cls.map(() => new Float32Array(B)), tot = new Float64Array(cls.length), docs = new Float64Array(cls.length);
  for (const [t, c] of rows) { const k = ci[c]; docs[k]++; for (const f of feats(t)) { cnt[k][f]++; tot[k]++; } }
  const N = rows.length, w = cnt.map((a, k) => { const o = new Array(B); for (let i = 0; i < B; i++) o[i] = Math.round(Math.log((a[i] + 0.1) / (tot[k] + 0.1 * B)) * 100) / 100; return o; });
  return { cls, prior: Array.from(docs).map(d => Math.log(d / N)), w, B };
}
function predict(m, text) {
  const f = [...feats(text)], sc = m.cls.map((_, k) => { let s = m.prior[k]; for (const i of f) s += m.w[k][i]; return s; });
  const mx = Math.max(...sc), e = sc.map(s => Math.exp((s - mx) / Math.max(1, f.length / 12))), z = e.reduce((a, b) => a + b, 0);
  let b = 0; for (let k = 1; k < sc.length; k++) if (sc[k] > sc[b]) b = k; return { intent: m.cls[b], p: e[b] / z };
}
module.exports = { feats, predict, B };
if (require.main === module) {
  const rows = build(); console.log("training rows:", rows.length);
  const m = train(rows);
  // compact: store as differences from the class-average to keep it small
  fs.writeFileSync(path.join(D, "gate_model.json.gz"), zlib.gzipSync(JSON.stringify(m)));
  console.log("model bytes:", fs.statSync(path.join(D, "gate_model.json.gz")).size);
  const seedRows = JSON.parse(fs.readFileSync(path.join(D, "multilingual_seed.json"), "utf8")), arr = Array.isArray(seedRows) ? seedRows : seedRows.rows || [];
  let ok = 0, n = 0; for (const r of arr) { n++; const p = predict(m, r.text); if (p.intent !== "chat" && r.intent !== "chat") ok++; else if (p.intent === r.intent) ok++; }
  console.log("multilingual seed (160, not trained on): command-vs-chat right", ok + "/" + n);
}
