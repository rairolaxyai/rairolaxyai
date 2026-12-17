// Hands-free voice session. The phone keeps the wake word ("ok Rairolaxy") and the mic; every sentence the user says afterwards is
// sent here with a session id. The backend remembers what is going on (last app, last goal, last number) so short follow-ups work
// ("ye ad hata do", "phir se", "wapas jao", "isko band karo"), and answers with phone actions or a screen-agent goal.
//   -> { kind: "act",   steps: [{action, args}], say }     do these native actions now
//   -> { kind: "agent", goal, say }                         let the screen agent (plan-lines) do it by looking at the screen
//   -> { kind: "chat" }                                     not a command: answer normally
const { understand } = require("./understand");

const SESS = new Map(); const TTL = 30 * 60 * 1000;
function sess(id) {
  const now = Date.now();
  for (const [k, v] of SESS) if (now - v.ts > TTL) SESS.delete(k);
  if (SESS.size > 5000) SESS.clear();
  let s = SESS.get(id); if (!s) { s = { n: 0, last: null, app: "", number: "" }; SESS.set(id, s); }
  s.ts = now; return s;
}

const DIG = { zero: 0, shunya: 0, "शून्य": 0, ek: 1, one: 1, "एक": 1, do: 2, two: 2, "दो": 2, teen: 3, three: 3, "तीन": 3, char: 4, chaar: 4, four: 4, "चार": 4,
  paanch: 5, panch: 5, five: 5, "पाँच": 5, "पांच": 5, chhe: 6, cheh: 6, chhah: 6, six: 6, "छह": 6, "छः": 6, saat: 7, seven: 7, "सात": 7, aath: 8, ath: 8, eight: 8, "आठ": 8,
  nau: 9, nine: 9, "नौ": 9 };
/** "9876543210", "98765 43210", "nau aath saat chhe ..." -> "9876543210" (6+ digits), else "" */
function number(text) {
  const t = String(text || "").toLowerCase().replace(/[०-९]/g, d => "०१२३४५६७८९".indexOf(d));
  let m = t.match(/\+?\d[\d\s\-]{4,}\d/); if (m) { const n = m[0].replace(/[^\d+]/g, ""); if (n.replace(/\D/g, "").length >= 5) return n; }
  const w = t.split(/[\s,]+/).map(x => (x in DIG ? String(DIG[x]) : x === "double" || x === "डबल" ? "D" : x === "triple" || x === "ट्रिपल" ? "T" : ""));
  let out = "", rep = 1;
  for (const x of w) { if (x === "D") { rep = 2; continue; } if (x === "T") { rep = 3; continue; } if (x === "") { continue; } out += x.repeat(rep); rep = 1; }
  return out.length >= 5 ? out : "";
}

const AD = /(\bad\b|ads\b|advert|विज्ञापन|ऐड|एड\b|ad\s*skip|skip\s*(?:the\s*)?(?:ad|ads|add)|add\s*(?:hata|skip|band))/i;
const AD_ACT = /(hata|hatao|हटा|skip|स्किप|band|बंद|close|हटाओ|nikal|निकाल|remove)/i;
const AGAIN = /^(?:phir\s*se|फिर\s*से|dobara|दोबारा|ek\s*aur\s*baar|एक\s*और\s*बार|repeat|wahi\s*(?:karo|kar do)|वही\s*(?:करो|कर दो))$/i;
const BACKW = /^(?:wapas\s*jao|वापस\s*जाओ|peeche\s*jao|पीछे\s*जाओ|go\s*back|back)$/i;
const MEDIA = [[/^(?:pause|रोको|ruko|रुको|video\s*(?:roko|pause))/i, "pause the playing video (tap the pause button or the video area)"], [/^(?:play|resume|chalao|चलाओ|chalu\s*karo)$/i, "resume the paused video"],
  [/^(?:next|agla|अगला)\s*(?:video|gaana|गाना)?$/i, "play the next video or song"], [/^(?:full\s*screen|फुल\s*स्क्रीन)/i, "make the video full screen"],
  [/^(?:like|लाइक)\s*(?:karo|कर)?$/i, "tap the like button"], [/^(?:subscribe|सब्सक्राइब)/i, "tap Subscribe"]];

// Settings that Android will not let an app flip directly: open the quick-settings panel and let the screen agent tap the tile.
// (Tile descriptions carry the state, e.g. "Bluetooth, Off", so the agent can see whether a tap is needed.)
const TILES = {
  bluetooth: "Bluetooth", wifi: "Wi-Fi / Internet", mobile_data: "Mobile data / Internet", hotspot: "Hotspot / Mobile Hotspot / Tethering", airplane: "Airplane mode / Flight mode",
  location: "Location", dnd: "Do Not Disturb / Priority only", battery_saver: "Battery saver / Power saving", rotation: "Auto-rotate / Portrait", nfc: "NFC", dark_mode: "Dark mode / Dark theme",
};
function toggleGoal(what, state) {
  const tile = TILES[what], want = state === "off" ? "OFF" : state === "on" ? "ON" : "the opposite of its current state";
  return `The notification shade / quick settings is open. If the tiles are not visible, swipe down once more (at most twice). Find the tile for: ${tile}. Its description usually shows the state (for example "Bluetooth, Off"). ` +
    `Goal: make it ${want}. If it already is ${want}, do nothing and finish saying it was already so. Otherwise tap that tile ONCE (the icon, not the small arrow). ` +
    `If a Settings page opens instead, find the main switch for ${tile} and tap it once if it is not in the wanted state. Do not touch any other tile. After the tap, look again and finish only when the state shows ${want}.`;
}
const DEV_SAY = { bluetooth: "ब्लूटूथ", wifi: "वाई-फ़ाई", mobile_data: "मोबाइल डेटा", hotspot: "हॉटस्पॉट", airplane: "एयरप्लेन मोड", location: "लोकेशन", dnd: "डू नॉट डिस्टर्ब", battery_saver: "बैटरी सेवर", rotation: "ऑटो-रोटेट", nfc: "NFC", dark_mode: "डार्क मोड" };

const SCREEN_DO = /(?:^|\s)(?:like|लाइक|follow|फॉलो|unfollow|share|शेयर|save|सेव|comment|कमेंट|tap|टैप|click|क्लिक|dabao|दबाओ|select|सेलेक्ट|choose|चुनो|scroll|स्क्रॉल|swipe|स्वाइप|zoom|ज़ूम|close|बंद\s+कर|hata|हटा|accept|allow|ok\s+dabao|submit|सबमिट|login|लॉगिन|logout|लॉगआउट|download|डाउनलोड|install|इंस्टॉल|upload|अपलोड|likho|लिखो|type|टाइप|search\s+bar|bhar|भरो|fill)(?=\s|$)/i;
const QUESTION = /(?:\?|\bkya\b|\bkaun\b|\bkaise\b|\bkyun\b|\bkitna\b|\bkab\b|\bkahan\b|क्या|कौन|कैसे|क्यों|कितना|कब|कहाँ|कहां|\bwhat\b|\bwho\b|\bhow\b|\bwhy\b)/i;

async function handle(input, ask) {
  const text = String((input && input.text) || "").trim().slice(0, 300);
  if (!text) return { error: "text is required" };
  const s = sess(String((input && input.session) || "anon").slice(0, 64)); s.n++;
  const low = text.toLowerCase();

  // 1. a number to dial  ("dialer par ye number dial karo 98765 43210", "nau aath saat ... dial karo")
  const num = number(text);
  if (num && /(dial|डायल|call|कॉल|lagao|लगाओ|milao|मिलाओ|number|नंबर)/i.test(low)) {
    s.number = num; s.last = { kind: "dial", number: num };
    return { kind: "act", steps: [{ action: "dial", args: { number: num } }], say: `${num.split("").join(" ")} डायल कर रहा हूँ। कॉल का बटन आप दबाइए।` };
  }
  if (num && s.last && s.last.kind === "dial_wait") { s.number = num; return { kind: "act", steps: [{ action: "dial", args: { number: num } }], say: "डायल कर रहा हूँ।" }; }

  // 2. ads on the current screen
  if (AD.test(low) && AD_ACT.test(low)) { s.last = { kind: "agent", goal: "skip ad" };
    return { kind: "agent", goal: "There is an advertisement on screen. Tap 'Skip', 'Skip ad', 'Skip ads', 'Close' or the X button of the ad. Do NOT tap the ad itself or any 'Install'/'Learn more'/'Visit' button. If no skip button is visible yet, wait 2 seconds and look again (at most 3 times).", say: "ऐड हटा रहा हूँ।" }; }

  // 3. follow-ups that depend on what happened before
  if (AGAIN.test(low) && s.last) return Object.assign({ say: "फिर से करता हूँ।" }, s.last.result || {});
  if (BACKW.test(low)) return { kind: "act", steps: [{ action: "device", args: { what: "back" } }], say: "पीछे जा रहा हूँ।" };
  for (const [re, goal] of MEDIA) if (re.test(low)) { const r = { kind: "agent", goal, say: "ठीक है।" }; s.last = { kind: "media", result: r }; return r; }

  // 3b. reels / shorts: swipe up N times with a pause so each one can be watched ("reel scroll karo", "5 reels", "reel dekhte raho")
  const st = require("../shared/intent").readStep ? require("../shared/intent").readStep(text) : null;
  if (st && st.op === "scroll" && st.slots && st.slots.reel) {
    const n = st.slots.n || 1, steps = [];
    for (let i = 0; i < n; i++) { steps.push({ action: "scroll", args: { dir: "down" } }); if (i < n - 1) steps.push({ action: "wait", args: { ms: st.slots.keep ? 6000 : 4000 } }); }
    s.last = { kind: "reel", result: { kind: "act", steps, say: "रील आगे बढ़ा रहा हूँ।" } };
    return { kind: "act", steps, say: n > 1 ? `${n} रील स्क्रॉल कर रहा हूँ। रोकना हो तो "रुको" बोलिए।` : "अगली रील।", stoppable: n > 1 };
  }

  // 4. everything else: normal understanding (rules -> word meanings -> speech/LLM), remembered for the next turn
  const u = await understand(text, ask, { noSpeech: true });
  const it = u && u.intent;
  if (!it || it.intent === "chat") {
    // not a known command, but it sounds like something to do on the screen ("is reel ko like karo", "follow kar do", "comment me nice likho") -> screen agent
    if (SCREEN_DO.test(low) && !QUESTION.test(low) && text.split(/\s+/).length <= 18) { s.last = { kind: "agent", goal: text }; return { kind: "agent", goal: text, say: "ठीक है, स्क्रीन देखकर करता हूँ।" }; }
    // the rules and word meanings did not get it. If the trained gate is sure it is a command, do not just chat: confirm, then use the screen agent
    const g = require("./gate").classify(text);
    if (g.command && !QUESTION.test(low) && text.split(/\s+/).length <= 18) return { kind: "confirm", prompt: `क्या आप चाहते हैं कि मैं यह करूँ: "${text}"? स्क्रीन देखकर करूँगा।`, agent: { goal: text }, gate: g.intent };
    return { kind: "chat" };
  }
  if (it.confirm) return { kind: "confirm", prompt: it.prompt || "क्या आपका मतलब यही है?", intent: it };
  if (it.intent === "device" && TILES[it.what]) {
    const n = DEV_SAY[it.what] || it.what, r = { kind: "act", steps: [{ action: "device", args: { what: "notifications" } }], then: { kind: "agent", goal: toggleGoal(it.what, it.state) }, say: `${n} ${it.state === "off" ? "बंद" : "चालू"} कर रहा हूँ।` };
    s.last = { kind: "device", result: r }; return r;
  }
  s.last = { kind: it.intent, result: { kind: "intent", intent: it } }; if (it.app) s.app = it.app;
  return { kind: "intent", intent: it, via: u.source };
}
module.exports = { handle, number, sess };
