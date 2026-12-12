// Turns any question into a very simple, board-style lesson: small steps the app can read aloud,
// write on the board and animate. Arithmetic in the lesson is re-checked here, not trusted from the model.
const { evaluate } = require("./mathcheck");
const { extractJson } = require("./phoneAgent");

const LEVELS = {
  child: "a 8-year-old: tiny sentences, everyday examples (roti, toffee, cricket), no jargon",
  simple: "a complete beginner: plain words, every term explained the first time it appears",
  normal: "a school student: clear steps with the reason for each step",
  expert: "an expert: concise, precise, skip the basics"
};

const TEACH_HINDI = /(hindi|हिंदी|हिन्दी).*(sikha|sikhao|सिखा|padhna|padhna|likhna|bolna|पढ़ना|लिखना|बोलना|learn|teach)|(sikha|सिखा|teach|learn).*(hindi|हिंदी|हिन्दी)|(varnamala|वर्णमाला|alphabet.*hindi)/i;

function isLanguageLesson(text) { return TEACH_HINDI.test(String(text || "")); }

function systemPrompt({ level, language, mode, today }) {
  const lang = { hindi: "simple Hindi (Devanagari)", hinglish: "Hinglish (Hindi in Roman letters)", english: "simple English" }[language] || "Hinglish (Hindi in Roman letters)";
  const base = `You are a patient teacher. Today is ${today}. Explain for ${LEVELS[level] || LEVELS.simple}. Language: ${lang}.
Return ONE JSON object only:
{"title":"...","summary":"one line answer","steps":[{"say":"what the teacher says aloud (1-2 short sentences)","write":"what appears on the board (short, math/text)","highlight":"optional part to highlight","pause":seconds}],"checks":[{"expr":"pure arithmetic like 3*4+2","expected":14}],"quiz":[{"q":"...","options":["..","..",".."],"answer":0}]}
Rules: 5-12 steps, ONE idea per step, smallest numbers possible, show every calculation on the board, end with the final answer and a 1-line recap.
Put EVERY arithmetic fact used in the lesson into "checks" (expr must use only digits, + - * / ^ ( ) and decimals).`;
  if (mode === "language") {
    return base + `\nThis is a LANGUAGE lesson for a person who cannot read, write or speak the language yet. Go slowly: show each letter/word in Devanagari (write), its Roman spelling and sound in "say", one example word with meaning, and what to repeat aloud. Start with the very first thing (a few letters or 5 useful words), never the whole alphabet. Add a quiz at the end.`;
  }
  return base;
}

function sanitize(plan) {
  if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) return null;
  const steps = plan.steps.slice(0, 20).map(s => ({
    say: String(s.say || "").slice(0, 400),
    write: String(s.write || "").slice(0, 300),
    highlight: s.highlight ? String(s.highlight).slice(0, 100) : undefined,
    pause: Math.min(10, Math.max(0, Number(s.pause) || 1))
  })).filter(s => s.say || s.write);
  if (!steps.length) return null;
  return {
    title: String(plan.title || "").slice(0, 120),
    summary: String(plan.summary || "").slice(0, 300),
    steps,
    checks: Array.isArray(plan.checks) ? plan.checks.slice(0, 30) : [],
    quiz: Array.isArray(plan.quiz) ? plan.quiz.slice(0, 5).filter(q => q && q.q && Array.isArray(q.options)) : []
  };
}

// Returns [{expr, expected, actual}] for every check that does NOT hold.
function verify(checks = []) {
  const bad = [];
  for (const c of checks) {
    try {
      const actual = evaluate(String(c.expr));
      const expected = Number(c.expected);
      if (!Number.isFinite(expected) || Math.abs(actual - expected) > 1e-6 * Math.max(1, Math.abs(actual))) bad.push({ expr: c.expr, expected: c.expected, actual });
    } catch { /* not pure arithmetic: cannot verify, skip */ }
  }
  return bad;
}

async function explain({ question, level = "simple", language = "hinglish", today, context = "", attachments }, ask) {
  const mode = isLanguageLesson(question) ? "language" : "concept";
  const system = systemPrompt({ level, language, mode, today });
  const msg = { role: "user", content: `${context ? context + "\n\n" : ""}Question: ${question}`, attachments };
  let out = await ask([msg], { systemPrompt: system, maxTokens: 6000, tier: "default" });
  let plan = sanitize(extractJson(out.answer));
  let repaired = false;

  if (plan) {
    const bad = verify(plan.checks);
    if (bad.length) {
      const fix = bad.map(b => `${b.expr} = ${b.actual} (you wrote ${b.expected})`).join("; ");
      out = await ask([msg, { role: "assistant", content: out.answer }, { role: "user", content: `Some arithmetic in your lesson is wrong: ${fix}. Return the full corrected JSON lesson.` }], { systemPrompt: system, maxTokens: 6000, tier: "smart" });
      const again = sanitize(extractJson(out.answer));
      if (again) { plan = again; repaired = true; }
    }
  }
  if (!plan) return { error: "Could not build the lesson." };
  const stillBad = verify(plan.checks);
  return { mode, ...plan, verified: stillBad.length === 0, repaired, unverified: stillBad.length ? stillBad : undefined, model: out.model };
}

module.exports = { explain, verify, sanitize, isLanguageLesson, systemPrompt };
