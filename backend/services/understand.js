// Understands a spoken/typed command that the rule parser could not (phoneCommand.parse returned null).
// One short model call -> a validated intent. The app only runs what comes back; it never trusts free text.
const { extractJson } = require("./phoneAgent");
const fewshot = require("./fewshot");
const speechDefault = require("./speechClient");
let rules = null; try { rules = require("../shared/intent"); } catch { }
let lex = null; try { lex = require("../shared/lexicon"); } catch { }

const INTENTS = {
  whatsapp_message: ["name", "text"],
  whatsapp_call: ["name"],
  phone_call: ["name"],
  sms: ["name", "text"],
  open_app: ["app"],
  play_youtube: ["query"],
  browse: ["query"],
  alarm: ["hour", "minute"],
  timer: ["seconds"],
  device: ["what"],
  chat: []
};

const SYSTEM = `You turn ONE spoken/typed command into a phone intent. The command can be in ANY language or script (Hindi, English, Hinglish, Spanish, Arabic, Bengali, Tamil, Chinese, Japanese, Korean, Swahili ...) and may have typos or speech-to-text errors. Keep names, messages and search queries in the language the user said them in; understand the command in any language.
Reply with ONE JSON object only: {"intent":"<name>","name":"","text":"","app":"","query":"","hour":0,"minute":0,"seconds":0,"business":false,"confidence":0.0,"ask":""}.
intents: whatsapp_message{name,text}, whatsapp_call{name}, phone_call{name}, sms{name,text}, open_app{app}, play_youtube{query}, browse{query: a web search or https URL}, alarm{hour(0-23),minute}, timer{seconds}, device{what: torch|volume|brightness|wifi|bluetooth|hotspot|airplane|location|mobile_data|screenshot|notifications|recents|back|home|lock, state: on|off|mute, dir: up|down|max}, chat (a normal question, not a phone action).
Rules:
- "name" holds ONLY the person word as said (mummy, papa, bhai, Rohit). Never put command words (message, bhejo, karo, ko, WhatsApp) in name or text.
- "text" is exactly what the user wants to send, in their words; if they only said "message karo" leave text empty and set "ask" to one short polite Hindi question for it.
- WhatsApp means normal WhatsApp: business=true only if the user said business.
- Websites, shopping, news, prices, forms, anything on the internet -> browse.
- If unsure, set confidence below 0.6 and put one short clarifying question in "ask". If it is a normal question or chat, intent is chat.
- Never produce actions about money transfer, OTP, password or PIN; use chat.`;

function validate(o) {
  if (!o || typeof o !== "object" || !INTENTS[o.intent]) return null;
  for (const k of INTENTS[o.intent]) {
    if (o[k] === undefined || o[k] === "" || o[k] === null) {
      if (k === "text") continue; // empty text is allowed: the app opens the chat and asks
      return null;
    }
  }
  const clean = { intent: o.intent, confidence: Math.max(0, Math.min(1, Number(o.confidence) || 0)) };
  for (const k of ["name", "text", "app", "query", "ask", "what", "state", "dir"]) if (typeof o[k] === "string") clean[k] = o[k].trim().slice(0, 300);
  for (const k of ["hour", "minute", "seconds"]) if (Number.isFinite(Number(o[k]))) clean[k] = Number(o[k]);
  clean.business = o.business === true;
  if (clean.intent === "alarm" && (clean.hour < 0 || clean.hour > 23 || clean.minute < 0 || clean.minute > 59)) return null;
  return clean;
}

const SECRET = /(\botp\b|ओटीपी|password|पासवर्ड|\bpin\b|\bcvv\b)/i;

async function understand(text, ask, opts = {}) {
  const t0 = String(text || "").trim().slice(0, 300);
  if (!t0) return { error: "text is required" };
  // misspelt command/app/person words are repaired first (instagrm, massege, yutube ...); the message text after "ki" is untouched
  const t = lex && lex.correct ? lex.correct(t0) : t0;
  if (SECRET.test(t)) return { intent: { intent: "chat", confidence: 1 } };
  // 1) the fast local rule reader (no model call, no network) handles the common cases instantly
  if (rules && !opts.noRules) {
    const r = rules.read(t);
    if (r && r.intent !== "chat" && INTENTS[r.intent]) {
      const sl = r.slots || {};
      const v = validate(Object.assign({ intent: r.intent, confidence: 0.95 }, sl));
      if (v) {
        v.needsAsk = ["whatsapp_message", "sms"].includes(v.intent) && !v.text;
        // an app the reader has never heard of may just be a mis-heard word: confirm before opening
        if (v.intent === "open_app" && lex && lex.explain(v.app).every(x => x.meaning === "unknown")) { v.confirm = true; v.prompt = lex.prompt("open_app", v); }
        return { intent: v, source: "rules" };
      }
    }
  }
  // 1a) word-meaning layer: builds the command from what each word means, in any word order
  let guess = null;
  if (lex && !opts.noLex) {
    const g = lex.read(t);
    if (g && INTENTS[g.intent]) {
      const v = validate(Object.assign({ intent: g.intent, confidence: g.confidence }, g.slots || {}));
      if (v) {
        v.needsAsk = ["whatsapp_message", "sms"].includes(v.intent) && !v.text;
        if (!g.confirm) return { intent: v, source: "meaning", why: g.why };
        v.confirm = true; v.prompt = g.prompt; guess = { intent: v, source: "meaning", why: g.why };
      }
    }
  }
  // 1b) optional speech service: fastText finds the language; for Indian languages AI4Bharat IndicTrans2 gives an English
  //     version that the (accurate) English rules can read. Names and message text stay in the user's own language.
  const sp = opts.speech || speechDefault;
  let langHint = "";
  if (sp && sp.configured && sp.configured() && !opts.noSpeech) {
    const L = await sp.detectLang(t);
    if (L && L.lang) {
      langHint = `Detected language: ${L.lang} (confidence ${L.p}).`;
      if (sp.INDIC && sp.INDIC.has(L.lang) && (L.lang !== "hi" || /[\u0900-\u097F]/.test(t))) {
        const tr = await sp.translateToEnglish(t, L.lang);
        if (tr && tr.text) {
          langHint += ` Machine English translation: "${tr.text}".`;
          const r2 = rules && rules.read(tr.text);
          if (r2 && ["open_app", "alarm", "timer", "play_youtube", "browse"].includes(r2.intent) && INTENTS[r2.intent]) {
            const v2 = validate(Object.assign({ intent: r2.intent, confidence: 0.85 }, r2.slots || {}));
            if (v2) return { intent: v2, source: "translate", lang: L.lang };
          }
        }
      }
    }
  }
  // 2) otherwise the model, shown the most similar labelled examples (any language)
  let out;
  const ex = opts.noFewshot ? "" : fewshot.block(t);
  let sys = ex ? SYSTEM + "\n\nSimilar labelled examples (follow their style; the command above may be in another language):\n" + ex : SYSTEM;
  if (langHint) sys += "\n\n" + langHint;
  try {
    out = await ask([{ role: "user", content: t }], { systemPrompt: sys, maxTokens: 220, tier: "fast" });
  } catch { return guess || { intent: null, reason: "model_unavailable" }; }
  const v = validate(extractJson(out && out.answer));
  if (!v) return guess || { intent: null, reason: "unparsed" };
  if (v.intent === "chat" && guess) return guess; // the model saw a plain chat, the word-meaning layer saw a command: ask the person
  v.needsAsk = v.confidence < 0.6 || (["whatsapp_message", "sms"].includes(v.intent) && !v.text && !!v.ask);
  if (v.intent !== "chat" && v.confidence < 0.75 && lex) { v.confirm = true; v.prompt = lex.prompt(v.intent, v); }
  return { intent: v, source: "model" };
}

module.exports = { understand, validate, INTENTS, SYSTEM };
