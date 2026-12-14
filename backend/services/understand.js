// Understands a spoken/typed command that the rule parser could not (phoneCommand.parse returned null).
// One short model call -> a validated intent. The app only runs what comes back; it never trusts free text.
const { extractJson } = require("./phoneAgent");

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
  chat: []
};

const SYSTEM = `You turn ONE spoken/typed command (Hindi, English or Hinglish, may have typos or speech-to-text errors) into a phone intent.
Reply with ONE JSON object only: {"intent":"<name>","name":"","text":"","app":"","query":"","hour":0,"minute":0,"seconds":0,"business":false,"confidence":0.0,"ask":""}.
intents: whatsapp_message{name,text}, whatsapp_call{name}, phone_call{name}, sms{name,text}, open_app{app}, play_youtube{query}, browse{query: a web search or https URL}, alarm{hour(0-23),minute}, timer{seconds}, chat (a normal question, not a phone action).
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
  for (const k of ["name", "text", "app", "query", "ask"]) if (typeof o[k] === "string") clean[k] = o[k].trim().slice(0, 300);
  for (const k of ["hour", "minute", "seconds"]) if (Number.isFinite(Number(o[k]))) clean[k] = Number(o[k]);
  clean.business = o.business === true;
  if (clean.intent === "alarm" && (clean.hour < 0 || clean.hour > 23 || clean.minute < 0 || clean.minute > 59)) return null;
  return clean;
}

const SECRET = /(\botp\b|ओटीपी|password|पासवर्ड|\bpin\b|\bcvv\b)/i;

async function understand(text, ask) {
  const t = String(text || "").trim().slice(0, 300);
  if (!t) return { error: "text is required" };
  if (SECRET.test(t)) return { intent: { intent: "chat", confidence: 1 } };
  let out;
  try {
    out = await ask([{ role: "user", content: t }], { systemPrompt: SYSTEM, maxTokens: 220, tier: "fast" });
  } catch { return { intent: null, reason: "model_unavailable" }; }
  const v = validate(extractJson(out && out.answer));
  if (!v) return { intent: null, reason: "unparsed" };
  v.needsAsk = v.confidence < 0.6 || (["whatsapp_message", "sms"].includes(v.intent) && !v.text && !!v.ask);
  return { intent: v };
}

module.exports = { understand, validate, INTENTS, SYSTEM };
