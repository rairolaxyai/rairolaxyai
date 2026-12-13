// Understands spoken phone commands (Hindi / Hinglish / English) WITHOUT an AI call, so common things
// are instant and never "literally play 'jao gaana wala'". Anything it cannot place exactly goes to the agent loop.
//
// plan = { kind: "direct", say, steps: [action] }   -> app runs the steps now
//      | { kind: "clarify", question }               -> ask the user (e.g. which song?)
//      | { kind: "agent", goal }                     -> app starts the screenshot/UI-tree loop (/api/phone/step)
//      | null                                        -> not a phone command: normal chat

const { parseWhen } = require("./schedule");

const APPS = [
  { re: /youtube|यूट्यूब|यू ट्यूब/i, name: "YouTube", pkg: "com.google.android.youtube" },
  { re: /spotify|स्पॉटिफाई/i, name: "Spotify", pkg: "com.spotify.music" },
  { re: /whatsapp|वॉट्सऐप|व्हाट्सएप|वाट्सएप|व्हाट्सऐप/i, name: "WhatsApp", pkg: "com.whatsapp", alt: ["com.whatsapp.w4b"] },
  { re: /\bclaude\b|क्लाउड|क्लॉड/i, name: "Claude", pkg: "com.anthropic.claude" },
  { re: /chatgpt|चैट\s*जीपीटी/i, name: "ChatGPT", pkg: "com.openai.chatgpt" },
  { re: /instagram|इंस्टाग्राम|insta\b/i, name: "Instagram", pkg: "com.instagram.android" },
  { re: /telegram|टेलीग्राम/i, name: "Telegram", pkg: "org.telegram.messenger" },
  { re: /gmail|जीमेल/i, name: "Gmail", pkg: "com.google.android.gm" },
  { re: /chrome|क्रोम/i, name: "Chrome", pkg: "com.android.chrome" },
  { re: /google\s*maps|गूगल\s*मैप|\bmaps?\b|मैप/i, name: "Maps", pkg: "com.google.android.apps.maps" },
  { re: /camera|कैमरा/i, name: "Camera", pkg: "com.android.camera" },
  { re: /settings|सेटिंग/i, name: "Settings", pkg: "com.android.settings" },
  { re: /facebook|फेसबुक/i, name: "Facebook", pkg: "com.facebook.katana" },
  { re: /snapchat|स्नैपचैट/i, name: "Snapchat", pkg: "com.snapchat.android" },
  { re: /phone|dialer|फोन|फ़ोन/i, name: "Phone", pkg: "com.google.android.dialer" }
];

const NUMBER = /(\+?\d[\d\s-]{6,15}\d)/;

function appIn(t) { return APPS.find(a => a.re.test(t)) || null; }

function stripApps(t) {
  let out = t;
  for (const a of APPS) out = out.replace(new RegExp(a.re.source, "gi"), " ");
  return out;
}

const STOP = new Set(("please plz pls zara jara mujhe mere liye meri mera ek koi kuch the a an some me for to on in ki ka ke ko se par pe per mein me aur and app ap apps song songs gana gaana gaane gane music video play chalao chala bajao baja lagao laga suna sunao karo kar do dena de open kholo khol jao jaao jaake jakar go search dhundo find chalu wala wali wale waala waali bhai yaar "+
  "प्ले गाना गाने गीत चलाओ चला बजाओ बजा लगाओ सुनाओ करो कर दो खोलो खोल जाओ जाके पर पे में मे को का की के से एक कोई कुछ यूट्यूब स्पॉटिफाई सर्च ढूंढो वाला वाली वाले भाई यार").split(" "));

function cleanQuery(t) {
  const words = stripApps(t).replace(/[^\p{L}\p{M}\p{N}\s'&.-]/gu, " ").split(/\s+/).filter(Boolean);
  return words.filter(w => !STOP.has(w.toLowerCase())).join(" ").trim();
}

function playRequest(t) {
  if (!/(play|chalao|chala|bajao|baja|lagao|laga|sunao|suna|सुनाओ|चलाओ|बजाओ|लगाओ|प्ले|गाना\s+सुन)/i.test(t)) return null;
  const app = appIn(t);
  if (app && !["YouTube", "Spotify"].includes(app.name)) return null;
  const q = cleanQuery(t);
  const which = app || APPS[0];
  if (!q || q.length < 2) {
    return { kind: "clarify", question: `Kaunsa gaana ya kis singer ka? Naam bataiye, main ${which.name} par wahi chalaunga.` };
  }
  const url = which.name === "Spotify"
    ? `spotify:search:${encodeURIComponent(q)}`
    : `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const steps = [{ action: "open_intent", app: which.pkg, uri: url }];
  // YouTube results page lists videos; ask the agent loop to tap the first real video result.
  if (which.name === "YouTube") steps.push({ action: "agent_hint", goal: `On YouTube results for "${q}", tap the first video (not an ad, not Shorts) so it starts playing.` });
  return { kind: "direct", say: `${which.name} par "${q}" chala raha hoon.`, steps };
}

function callRequest(t) {
  if (!/(call|कॉल|फोन\s*(करो|लगाओ)|phone\s*(karo|lagao)|dial|ring)/i.test(t)) return null;
  if (/whatsapp|वॉट्सऐप|व्हाट्सएप/i.test(t) && !NUMBER.test(t)) return { kind: "agent", goal: t };
  const n = t.match(NUMBER);
  if (n) {
    const number = n[1].replace(/[\s-]/g, "");
    return { kind: "direct", say: `${number} ko dial kar raha hoon.`, steps: [{ action: "open_intent", uri: `tel:${number}` }, { action: "needs_confirmation", why: "Call lagane se pehle aapki haan chahiye." }] };
  }
  const name = t.replace(/(call|कॉल|phone|फोन|फ़ोन|karo|करो|kar|कर|lagao|लगाओ|dial|ko|को|ki|की|please|zara|mujhe|मुझे|ek|एक|do|दो|ring|\bapne\b|\bmeri\b)/gi, " ").replace(/\s+/g, " ").trim();
  if (!name) return { kind: "clarify", question: "Kisko call karna hai? Naam ya number bataiye." };
  return { kind: "direct", say: `${name} ko call ke liye contact dhoond raha hoon.`, steps: [{ action: "call_contact", name }, { action: "needs_confirmation", why: `${name} ko call lagane se pehle haan chahiye.` }] };
}

function messageRequest(t) {
  if (!/(message|msg|sms|मैसेज|मेसेज|संदेश|text|bhej|भेज|send)/i.test(t)) return null;
  const app = appIn(t);
  const body = t.match(/(?:ki|कि|that|saying|likh(?:o|kar)?|लिख(?:ो|कर)?)\s+["“']?(.+?)["”']?\s*$/i);
  const text = body ? body[1].trim() : null;
  const num = t.match(NUMBER);
  let who = num ? num[1].replace(/[\s-]/g, "") : null;
  if (!who) {
    const m = t.match(/^(?:.*?\b(?:send|bhejo|bhej do|भेजो|भेज दो)\b\s+)?(.+?)\s+(?:ko|को|to)\s+/i);
    if (m) who = stripApps(m[1]).replace(/(message|msg|sms|मैसेज|text|ek|एक|bhejo|भेजो|send|karo|करो)/gi, " ").replace(/\s+/g, " ").trim() || null;
  }
  // Messaging inside another app (Claude, WhatsApp to a name, Telegram...) is a screen task.
  if (app && app.name !== "Phone") {
    // ANY contact works: a number goes straight to wa.me; a name is searched inside the app by the agent loop.
    if (app.name === "WhatsApp" && num && text) {
      return { kind: "direct", say: `WhatsApp par ${who} ko message taiyaar kar raha hoon.`, steps: [{ action: "open_intent", app: app.pkg, alt: app.alt || [], uri: `https://wa.me/${who.replace(/^\+/, "")}?text=${encodeURIComponent(text)}` }, { action: "needs_confirmation", why: "Message bhejne se pehle aapki haan chahiye." }] };
    }
    return { kind: "agent", goal: t, app: app.pkg, alt: app.alt || [], contact: who, text };
  }
  if (!who) return { kind: "clarify", question: "Message kisko bhejna hai? Naam ya number bataiye." };
  if (!text) return { kind: "clarify", question: `${who} ko kya likhna hai?` };
  if (num) return { kind: "direct", say: `${who} ko SMS taiyaar kar raha hoon.`, steps: [{ action: "open_intent", uri: `smsto:${who}?body=${encodeURIComponent(text)}`.replace("?body=", "?body=") }, { action: "needs_confirmation", why: "SMS bhejne se pehle aapki haan chahiye." }] };
  return { kind: "direct", say: `${who} ko message taiyaar kar raha hoon.`, steps: [{ action: "compose_sms", name: who, text }, { action: "needs_confirmation", why: `${who} ko message bhejne se pehle haan chahiye.` }] };
}

function alarmRequest(t) {
  if (!/(alarm|अलार्म|उठा(ना|ओ)|jaga(na|o)|wake\s*me)/i.test(t)) return null;
  const m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm|बजे|baje|सुबह|शाम|रात)?/i);
  if (!m) return { kind: "clarify", question: "Alarm kitne baje ka lagana hai?" };
  let h = Number(m[1]); const min = Number(m[2] || 0);
  const pm = /pm|शाम|रात|evening|night|raat|shaam/i.test(t);
  const am = /am|सुबह|subah|morning/i.test(t);
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  if (h > 23 || min > 59) return { kind: "clarify", question: "Time samajh nahi aaya, jaise 'subah 6:30' bataiye." };
  return { kind: "direct", say: `Alarm ${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")} ka set kar raha hoon.`, steps: [{ action: "set_alarm", hour: h, minute: min }] };
}

function mapsRequest(t) {
  const m = t.match(/(?:navigate|route|directions?|raasta|रास्ता|रूट|नेविगेट)\s*(?:to|for|ka|का|tak)?\s*(.+)/i) ||
    t.match(/(.+?)\s+(?:ka\s+raasta|का\s+रास्ता|ka\s+route|तक\s+का\s+रास्ता|navigate)/i);
  if (!m) return null;
  const place = cleanQuery(m[1]);
  if (!place) return { kind: "clarify", question: "Kahan jana hai?" };
  return { kind: "direct", say: `${place} ka rasta khol raha hoon.`, steps: [{ action: "open_intent", app: "com.google.android.apps.maps", uri: `google.navigation:q=${encodeURIComponent(place)}` }] };
}

function scrollRequest(t) {
  if (/(scroll|स्क्रॉल|neeche|नीचे|upar|ऊपर|swipe|next reel|agla reel|अगला)/i.test(t)) {
    const up = /(upar|ऊपर|up\b|peeche|पीछे|back)/i.test(t);
    return { kind: "direct", say: up ? "Upar scroll kar raha hoon." : "Neeche scroll kar raha hoon.", steps: [{ action: "swipe", direction: up ? "down" : "up" }] };
  }
  return null;
}

function openRequest(t) {
  if (!/(open|kholo|khol|खोलो|खोल|launch|chalu\s*karo|start)/i.test(t)) return null;
  const app = appIn(t);
  if (!app) return null;
  const rest = cleanQuery(t);
  if (rest && rest.length > 2) return { kind: "agent", goal: t, app: app.pkg }; // "open Claude and send ..."
  return { kind: "direct", say: `${app.name} khol raha hoon.`, steps: [{ action: "launch_app", app: app.pkg, alt: app.alt || [] }] };
}

const SYSTEM_BUTTONS = [
  [/(go\s*home|home\s*(par|pe)\s*(jao|chalo)|होम\s*(पर|पे)\s*जाओ)/i, { action: "home" }, "Home par ja raha hoon."],
  [/(go\s*back|wapas\s*jao|peeche\s*jao|पीछे\s*जाओ|वापस\s*जाओ)/i, { action: "back" }, "Peeche ja raha hoon."],
  [/(recent\s*apps|recents|सारे\s*ऐप)/i, { action: "recents" }, "Recent apps khol raha hoon."]
];

const EMERGENCY = /(\b(100|101|102|108|112|1091|1098|181|1930)\b|police|पुलिस|ambulance|एम्बुलेंस|एम्बुलैंस|fire\s*brigade|फायर\s*ब्रिगेड|दमकल|emergency|इमरजेंसी)/i;
const CALLWORD = /(call|कॉल|dial|ring|फोन\s*(करो|लगाओ)|phone\s*(karo|lagao)|milao|मिलाओ|lagao|लगाओ|bulao|बुलाओ)/i;
const SECRET = /(\botp\b|ओटीपी|password|पासवर्ड|\bpin\b|\bcvv\b|card number|कार्ड नंबर)/i;

// Emergency numbers are never dialled on a casual or joking command: the user must say the whole phrase.
function emergencyRequest(t) {
  if (!EMERGENCY.test(t) || !CALLWORD.test(t)) return null;
  const n = (/(ambulance|एम्बुलेंस|एम्बुलैंस|\b108\b|\b102\b)/i.test(t) ? ["Ambulance", "108"]
    : /(fire|फायर|दमकल|\b101\b)/i.test(t) ? ["Fire brigade", "101"]
    : /\b1930\b/.test(t) ? ["Cyber crime helpline", "1930"]
    : /\b1098\b/.test(t) ? ["Childline", "1098"]
    : ["Police", "112"]);
  return {
    kind: "direct",
    emergency: true,
    say: `Ye emergency number hai (${n[0]} ${n[1]}). Kya sach me lagana hai?`,
    steps: [
      { action: "needs_confirmation", strong: true, phrase: "haan, emergency lagao", why: `${n[0]} (${n[1]}) emergency number hai. Mazaak ya galti to nahi? Sach me lagana ho to bolo: haan, emergency lagao.` },
      { action: "open_intent", uri: `tel:${n[1]}` }
    ]
  };
}

function parse(text, opts = {}) {
  const t0 = String(text || "").trim();
  if (!t0 || t0.length > 300) return null;
  if (SECRET.test(t0) && /(bhej|भेज|send|bol|बोल|batao|बताओ|type|likh|लिख)/i.test(t0)) {
    return { kind: "direct", say: "OTP, password ya PIN main kisi ko nahi bhejta.", steps: [] };
  }
  // "8 baje mummy ko good morning bhejna": same plan, plus a schedule time (the app sets an exact alarm)
  const when = parseWhen(t0, opts.now || new Date(), opts.tzOffsetMin ?? 330);
  if (when && when.rest && /(message|msg|मैसेज|bhej|भेज|send|सेंड|likh|लिख|whatsapp|व्हाट्स|call|कॉल)/i.test(when.rest)) {
    if (EMERGENCY.test(when.rest)) return { kind: "direct", say: "Emergency number par schedule call main nahi lagata.", steps: [] };
    const inner = parseNow(when.rest.replace(/\b(tum|tu|aap|zara|jara|please|plz)\b|तुम|आप|ज़रा|जरा/gi, " ").replace(/\s+/g, " ").trim());
    if (inner && inner.kind === "direct") {
      return { ...inner, schedule: { atMs: when.atMs, atIso: new Date(when.atMs).toISOString(), label: inner.say }, say: `Schedule kar doon? ${inner.say}` };
    }
    if (inner && inner.kind === "agent") {
      return { ...inner, schedule: { atMs: when.atMs, atIso: new Date(when.atMs).toISOString(), label: inner.goal }, say: "Schedule kar doon?" };
    }
    if (inner && inner.kind === "clarify") return inner;
  }
  return parseNow(t0);
}

function parseNow(text) {
  const t = String(text || "").trim();
  if (!t || t.length > 300) return null;
  const em = emergencyRequest(t);
  if (em) return em;
  for (const [re, step, say] of SYSTEM_BUTTONS) if (re.test(t)) return { kind: "direct", say, steps: [step] };
  return (
    openRequestFirst(t) ||
    alarmRequest(t) ||
    callRequest(t) ||
    messageRequest(t) ||
    playRequest(t) ||
    mapsRequest(t) ||
    scrollRequest(t) ||
    null
  );
}

// "open Claude and send ..." must stay an agent task even though it also says "send".
function openRequestFirst(t) {
  const o = openRequest(t);
  if (o && o.kind === "agent") return o;
  if (o && !/(message|msg|bhej|send|भेज|call|play|chalao)/i.test(t)) return o;
  return null;
}

module.exports = { parse, cleanQuery, APPS, emergencyRequest };
