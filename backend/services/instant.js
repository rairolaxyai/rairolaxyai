// Answers that need no AI at all: date, time, day, plain arithmetic. Returned in well under a millisecond.
const { evaluate, format } = require("./mathcheck");

const DEVANAGARI = /[ऀ-ॿ]/;
const HINGLISH = /\b(aaj|abhi|kya|kitna|kitne|hai|hota|baje|samay|tarikh|din|batao|bata)\b/i;

function lang(text) {
  if (DEVANAGARI.test(text)) return "hi";
  if (HINGLISH.test(text)) return "hl";
  return "en";
}

function parts(timezone, now) {
  let tz = timezone || "Asia/Kolkata";
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { tz = "Asia/Kolkata"; }
  const f = (opts, loc = "en-IN") => new Intl.DateTimeFormat(loc, { timeZone: tz, ...opts }).format(now);
  return {
    tz,
    weekday: f({ weekday: "long" }),
    weekdayHi: f({ weekday: "long" }, "hi-IN"),
    date: f({ day: "numeric", month: "long", year: "numeric" }),
    dateHi: f({ day: "numeric", month: "long", year: "numeric" }, "hi-IN"),
    time: f({ hour: "numeric", minute: "2-digit", hour12: true })
  };
}

const ASKS_TIME = /(what('?s| is)?\s+(the\s+)?time|time\s+(kya|kitna|ho)|kitne\s+baje|समय\s+(क्या|कितना)|कितने\s+बजे|टाइम\s+क्या|abhi\s+kya\s+time|samay\s+kya|current time)/i;
const ASKS_DATE = /(today'?s?\s+date|what('?s| is)?\s+(the\s+)?date|date\s+kya|aaj\s+(ki\s+|kya\s+)?(date|tarikh)|aaj\s+ki\s+date\s+kya|आज\s+की\s+(तारीख|तिथि\s+क्या\s+है\s+तारीख)|आज\s+कौन\s+सी\s+तारीख|तारीख\s+क्या|aaj\s+kaun\s*si\s+(date|tarikh))/i;
const ASKS_DAY = /(what\s+day|which\s+day|aaj\s+kaun\s*sa\s+din|aaj\s+kya\s+din|आज\s+कौन\s+सा\s+दिन|आज\s+क्या\s+वार|आज\s+कौन\s+सा\s+वार|day\s+today)/i;

function dateTime(text, { timezone, now = new Date() } = {}) {
  const t = String(text).trim();
  if (t.length > 80) return null;
  const wantsTime = ASKS_TIME.test(t);
  const wantsDate = ASKS_DATE.test(t);
  const wantsDay = ASKS_DAY.test(t);
  if (!wantsTime && !wantsDate && !wantsDay) return null;
  const p = parts(timezone, now);
  const l = lang(t);
  const bits = [];
  if (l === "hi") {
    if (wantsDay || wantsDate) bits.push(`आज ${p.weekdayHi}, ${p.dateHi} है।`);
    if (wantsTime) bits.push(`अभी समय ${p.time} है।`);
  } else if (l === "hl") {
    if (wantsDay || wantsDate) bits.push(`Aaj ${p.weekday}, ${p.date} hai.`);
    if (wantsTime) bits.push(`Abhi ${p.time} baj rahe hain.`);
  } else {
    if (wantsDay || wantsDate) bits.push(`Today is ${p.weekday}, ${p.date}.`);
    if (wantsTime) bits.push(`It's ${p.time} right now.`);
  }
  return { kind: "datetime", answer: bits.join(" ") + ` (${p.tz})` };
}

// "25*4+3", "what is 15% of 2400", "2400 का 15%", "1200 ÷ 8 kitna hota hai"
function arithmetic(text) {
  let t = String(text).trim();
  if (t.length > 120) return null;
  const pct = t.match(/(\d+(?:\.\d+)?)\s*%\s*(?:of|का|ka)\s*(\d[\d,]*(?:\.\d+)?)/i) ||
    t.match(/(?:what\s+is|calculate|find)?\s*(\d+(?:\.\d+)?)\s*(?:percent|प्रतिशत)\s*(?:of|का|ka)\s*(\d[\d,]*(?:\.\d+)?)/i);
  const rev = t.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:का|ka|of)\s*(\d+(?:\.\d+)?)\s*(?:%|percent|प्रतिशत)/i);
  try {
    if (rev) {
      const v = (Number(rev[2]) / 100) * Number(rev[1].replace(/,/g, ""));
      return { kind: "arithmetic", answer: `${rev[2]}% of ${rev[1]} = **${format(v)}**` };
    }
    if (pct) {
      const v = (Number(pct[1]) / 100) * Number(pct[2].replace(/,/g, ""));
      return { kind: "arithmetic", answer: `${pct[1]}% of ${pct[2]} = **${format(v)}**` };
    }
    const cleaned = t
      .replace(/\b(what\s+is|what's|calculate|solve|find|compute|kitna\s+hota\s+hai|kitna\s+hoga|kitna|hota\s+hai|batao|bata\s+do|equals?|कितना\s+होता\s+है|कितना\s+होगा|निकालो|बताओ|plus|minus|times|into|by|divided)\b/gi, (m) =>
        ({ plus: "+", minus: "-", times: "*", into: "*", by: "/", divided: "" })[m.toLowerCase()] ?? " ")
      .replace(/[=?]+\s*$/g, "")
      .replace(/[=?]/g, " ")
      .trim();
    if (!/\d/.test(cleaned) || !/[+\-*/^×÷xX%√²³]|sqrt/.test(cleaned)) return null;
    if (/[a-wyzA-WYZ]{2,}/.test(cleaned.replace(/sqrt|abs|pi/gi, ""))) return null;
    const v = evaluate(cleaned);
    return { kind: "arithmetic", answer: `${cleaned.replace(/\s+/g, " ")} = **${format(v)}**` };
  } catch {
    return null;
  }
}

function tryInstant(text, opts = {}) {
  return dateTime(text, opts) || arithmetic(text);
}

module.exports = { tryInstant, dateTime, arithmetic };
