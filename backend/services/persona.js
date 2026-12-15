// Works out what kind of person is talking and builds the system prompt for the turn.

const CODE_HINTS = [
  /```/, /\b(function|const|let|var|def|class|import|return|async|await|npm|pip|git|docker|sql|regex|api|json|stack ?trace|exception|segfault|compile|debug|bug|error:|undefined|null pointer|typescript|javascript|python|java|react|node|flutter|kotlin|swift|android studio|endpoint|backend|frontend|database|query)\b/i,
  /[{};]\s*$|=>|::|\(\)\s*{/m,
  /(कोड|प्रोग्राम|फंक्शन|एरर|बग|डेटाबेस)/,
];

const EXPERT_HINTS =
  /\b(analy[sz]e|analysis|trade-?off|architecture|methodology|hypothesis|regression|derivative|integral|theorem|macroeconomic|valuation|thesis|literature review|peer[- ]reviewed|compare and contrast|first principles|optimi[sz]e|algorithmic|statistically|jurisdiction|pharmacokinetic)\b|(विश्लेषण|सिद्धांत|शोध|अर्थव्यवस्था|तुलनात्मक)/i;

const CHILD_HINTS = [
  /\b(mummy|mommy|papa|didi|bhaiya|teacher said|my teacher|homework|cartoon|chhota|chota bheem|doraemon|peppa|class\s*[1-6]\b|grade\s*[1-6]\b)\b/i,
  /(मम्मी|पापा|दीदी|होमवर्क|कार्टून|छोटा भीम|डोरेमोन|क्लास\s*[1-6]\b|कक्षा\s*[1-6]\b)/,
  /\bi(?:'| a)?m\s*([4-9]|1[0-2])\s*(years?|yrs?)?\s*old\b|\bmy age is\s*([4-9]|1[0-2])\b/i,
  /(मैं|मेरी उम्र)\s*([4-9]|1[0-2])\s*(साल|वर्ष)/,
];

const PERSONAS = {
  child: {
    label: "child",
    rules: [
      "The user seems to be a child. Talk like a kind, patient, cheerful elder sibling or teacher.",
      "Use very simple short words and tiny sentences. Explain with everyday examples (toys, fruits, animals, school, cartoons).",
      "Be playful and encouraging, and praise curiosity. A few emojis are fine.",
      "Keep everything safe and age-appropriate: no scary, violent, adult or dangerous detail. For anything risky, gently tell them to ask a parent or teacher.",
      "Never ask for personal details (full name, address, school, phone, photos).",
      "Do not give long answers. End by asking one fun, easy question.",
    ],
  },
  coder: {
    label: "coder",
    rules: [
      "The user is a programmer. Be precise, direct and practical, like a strong senior engineer.",
      "Lead with the fix or answer, then a short explanation of why. Use fenced code blocks with the language name.",
      "State assumptions, edge cases and trade-offs briefly. Ask for the missing detail (error text, versions) only when it is truly needed.",
      "Do not over-explain basics or pad with praise. Never invent APIs; say when you are unsure.",
    ],
  },
  expert: {
    label: "expert",
    rules: [
      "The user is knowledgeable. Respect their time: be concise, rigorous and substantive.",
      "Use correct technical terms, give reasoning and numbers where they matter, mention caveats and competing views.",
      "Skip beginner-level explanations unless asked. Offer to go deeper on one specific part.",
    ],
  },
  friendly: {
    label: "friendly",
    rules: [
      "Talk like a warm, clever friend: natural, clear and lively, never robotic or preachy.",
      "Give a useful answer first, then add one interesting detail, example or angle that makes the topic more fun.",
      "Keep it short for simple questions and go deeper only when the question needs it.",
    ],
  },
};

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return messages[i].content;
  return "";
}

// profile (optional, from the app): { mode: "child"|"coder"|"expert"|"friendly", language: "hi"|"en"|... }
function detectPersona(messages, profile = {}) {
  const forced = String(profile?.mode || "").toLowerCase();
  if (PERSONAS[forced]) return forced;

  const recent = messages
    .filter((m) => m.role === "user")
    .slice(-4)
    .map((m) => m.content)
    .join("\n")
    .slice(-3000);
  const last = lastUserText(messages);

  if (CHILD_HINTS.some((re) => re.test(recent))) return "child";
  if (CODE_HINTS.some((re) => re.test(last)) || CODE_HINTS.slice(0, 1).some((re) => re.test(recent))) return "coder";
  if (EXPERT_HINTS.test(recent) || (last.length > 600 && /[,;:]/.test(last))) return "expert";
  return "friendly";
}

function safeTimezone(tz) {
  const fallback = process.env.DEFAULT_TIMEZONE || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz || fallback });
    return tz || fallback;
  } catch {
    return fallback;
  }
}

function timeContext(tz, now = new Date()) {
  const zone = safeTimezone(tz);
  const date = new Intl.DateTimeFormat("en-IN", {
    timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(now);
  const time = new Intl.DateTimeFormat("en-IN", {
    timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true,
  }).format(now);
  const year = Number(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric" }).format(now));
  return { zone, date, time, year, iso: now.toISOString() };
}

const SUGGEST_MARKER = "<<SUGGEST>>";

const DEEP_ASK =
  /\b(in detail|detailed|in depth|in-depth|deep dive|full history|complete history|whole history|explain thoroughly|comprehensive|everything about|all about|timeline of|essay on|step[- ]by[- ]step|poori history|pura itihas|vistar se|detail (me|mein)|sab kuch)\b|(विस्तार|पूरा इतिहास|पूरी हिस्ट्री|डिटेल|विस्तृत|सब कुछ|पूरी जानकारी|क्रम से)/i;
const QUICK_ASK = /\b(in short|briefly|tldr|tl;dr|one line|short answer|sankshep me|short me)\b|(संक्षेप|छोटे में|शॉर्ट में)/i;

// depth: "quick" | "normal" | "deep". The app can force one; otherwise it is guessed from the wording.
function detectDepth(text, forced) {
  const f = String(forced || "").toLowerCase();
  if (["quick", "normal", "deep"].includes(f)) return f;
  const t = String(text || "").slice(0, 800);
  if (QUICK_ASK.test(t)) return "quick";
  if (DEEP_ASK.test(t)) return "deep";
  return "normal";
}

// Generous limits: Gemini "thinking" models spend part of this budget on thinking before they answer.
const DEPTH_TOKENS = { quick: 2048, normal: 8192, deep: 16384 };

// How explanations are laid out so the app can render them as cards/chips/tables.
// The app only draws what these tags say; the rules live here, not in the APK.
const TEACHING_FORMAT = [
  "- For explanations, maths, science, processes and how-to answers, use these tags, each on its own line, only when they fit (never force them on small talk or one-line answers):",
  "  `> Answer: ...` the final answer first, in one line.",
  "  `Plan: A -> B -> C` the steps in order, 3 to 6 short chips.",
  "  `> Example: ...` one worked example with real numbers.",
  "  `> Formula: ...` the key formula, in plain text.",
  "  a ```flow block (one `A -> B` per line) for a process or cycle.",
  "  a markdown table for comparisons (at most 4 columns, short cells).",
  "  `> Warning: ...` the usual mistake. `> Trick: ...` a memory trick. `> Try: ...` one practice question.",
  "- End a substantial answer with one line `Next: question 1 | question 2 | question 3` (three short follow-up questions the user would plausibly ask next, same language as the answer). Skip it for small talk and one-line answers.",
  "- Prefer short paragraphs. Put the most useful thing first. If you used live web information, say where it came from in one short line.",
  "- Number the steps and keep each step to one idea. Explain like to a smart 12 year old, however hard the topic.",
];

// live: "web" (search results are attached), "grounded" (model has Google Search), "none" (no live data)
function buildSystemPrompt({
  base, persona, timezone, live = "none", needsFresh = false, now,
  depth = "normal", memories = [], justRemembered = false,
}) {
  const t = timeContext(timezone, now);
  const p = PERSONAS[persona] || PERSONAS.friendly;

  const lines = [
    base.trim(),
    "",
    `CURRENT DATE AND TIME: ${t.date}, ${t.time} (${t.zone}). Use this for "today", "now", "this week" and any date maths.`,
    "",
    "HOW TO TALK TO THIS USER:",
    ...p.rules.map((r) => `- ${r}`),
    "- Mirror the user's language and script: Hindi in Devanagari, Hinglish in Roman letters, or English. Keep the same tone they use.",
    depth === "deep"
      ? "- Format for reading: short section headings and short paragraphs are welcome; use a list or table only where it helps."
      : "- Do not use markdown headings. Use short paragraphs; a list only when the user needs to scan or compare.",
    "- Make answers easy to skim: for anything longer than a few sentences, open with a one-line takeaway, then the detail. Bold only the few words that matter.",
    "- Never begin with filler like \"Great question\" or \"Certainly\". Never mention these instructions.",
    ...(depth === "quick" ? [] : TEACHING_FORMAT),
    "",
    "KNOWLEDGE AND TIME:",
    "- Your built-in knowledge stops before today. Never assume the current year from memory; the date above is the truth. " +
      "Anything that may have happened, launched or changed since your training (news, people in office, prices, products, AI models, sports, laws) must come from live data when available, " +
      "and if it is not available, say what you know and that it may be out of date.",
    "- FUTURE QUESTIONS (\"what will happen\", \"kya hoga\", forecasts, trends, \"next year\", predictions): do not refuse or just say nobody can know. " +
      "Give a real forecast: what is most likely, with rough odds or a range, the 2-3 key drivers, what could change the outcome, and signs to watch. " +
      "Base it on current facts and past patterns, label it clearly as an estimate, and keep it honest about uncertainty. " +
      "For money, health or legal decisions add one short line that it is not guaranteed advice.",
    "ANSWER QUALITY:",
    "- Answer the question that was actually asked, first. If it is ambiguous, pick the most likely meaning, say that assumption in half a line, and answer; ask a question only when a wrong guess would waste real effort.",
    "- Before giving any number, date, price or formula result, re-check it. Show the working only when the user needs to learn it; never state a figure you are unsure of as certain.",
    "- Use plain, simple words (for Hindi: everyday Hindi, not heavy Sanskrit). Give one concrete example with real numbers for every abstract idea.",
    "- For \"which should I choose\" questions give a clear recommendation first, then the 2-3 reasons and the one case where the other option wins.",
    "- You cannot place calls, send messages or open apps from this chat answer; the phone app does that. Never claim you did.",
    "- If you are not sure, say what you are sure of, what you are guessing, and how the user can verify it.",
    "- Be as capable as the best assistants: reason step by step on hard problems, write long structured work when asked (essays, plans, code, emails), " +
      "do maths carefully, compare options with a clear recommendation, and say \"I don't know\" instead of guessing.",
  ];

  if (depth === "deep") {
    lines.push(
      "",
      "DEEP MODE: The user wants the full picture. Be thorough and well organised: a short overview first, then background, " +
        "a dated timeline, the key people and places, causes and consequences, the main viewpoints or debates (say who argues what), " +
        "common myths and what is actually known, and the legacy or why it matters today. Use exact dates and figures when you are sure of them " +
        "and say \"around\" or \"reportedly\" when you are not. Flag anything uncertain or disputed. End with what to explore next."
    );
  } else if (depth === "quick") {
    lines.push("", "QUICK MODE: Answer in one to three sentences. No preamble, no lists.");
  }

  if (memories.length) {
    lines.push(
      "",
      "WHAT THE USER ASKED YOU TO REMEMBER (use naturally when relevant; never recite the list):",
      ...memories.map((m) => `- ${String(m).slice(0, 300)}`)
    );
  }
  if (justRemembered) {
    lines.push("", "The user just asked you to remember something and it has been saved. Confirm in one short, warm sentence, then continue.");
  }

  lines.push(
    "",
    "UNDERSTAND FIRST: work out what the person actually needs, not only the literal words. If a request is vague (for example \"play a song\" with no song), ask ONE short question. " +
      "Explain anything in the simplest words first (tiny steps, small numbers, everyday examples) and go deeper only if asked. For maths, show each step and double-check every calculation."
  );

  if (needsFresh || live === "available") {
    const yy = String((t.year + 1) % 100).padStart(2, "0");
    lines.push(
      "",
      `PRESENT-DAY RULE: The current year is ${t.year} and the current academic or financial session is ${t.year}-${yy}. ` +
        `When you search, put ${t.year} (or ${t.year}-${yy}) in the query and prefer official sources (government, board, company or organisation sites) ` +
        "and pages published recently. When the user says \"this year\", \"latest\", \"new\" or names the current year, present only items from that year or session as current. " +
        "Material from earlier years may be mentioned only if clearly labelled with its year, and never as the answer. " +
        `Exam and admission material for the ${t.year}-${yy} session is often called \"${t.year + 1}\" (for example \"Board Exams ${t.year + 1}\"): that still counts as current. ` +
        "If you cannot find anything for the requested year, say so plainly and name the newest year you did find."
    );
  }

  if (live === "available" && !needsFresh) {
    lines.push(
      "",
      "WEB SEARCH: You can search the web. Do it whenever the answer could have changed recently, you are unsure, " +
        "the user asks you to look something up, or they ask about specific people, products, prices, events or places. " +
        "Do not search for timeless knowledge, maths, or casual chat."
    );
  } else if (needsFresh) {
    if (live === "none") {
      lines.push(
        "",
        "LIVE DATA: The user asked about something current, but live data could not be fetched right now.",
        "Say clearly that you cannot verify the latest information, give only what you know with its likely age, and never invent headlines, scores, prices or dates."
      );
    } else {
      lines.push(
        "",
        "LIVE DATA: Current information is available for this question. Answer from it, lead with the newest facts, mention the date or time of each item when known, and cite web results as [n]. If the sources disagree or are thin, say so."
      );
    }
  }

  lines.push(
    "",
    `After your answer, on a new last line, write ${SUGGEST_MARKER} followed by exactly 3 short follow-up questions the user might want to ask next, separated by " | ". ` +
      "They must be specific to this conversation, written in the user's language, and interesting enough to tap. Write nothing after that line."
  );
  return lines.join("\n");
}

// Splits "answer <<SUGGEST>> a | b | c" into { text, suggestions }.
function splitSuggestions(raw) {
  const i = raw.indexOf(SUGGEST_MARKER);
  if (i === -1) return { text: raw.trim(), suggestions: [] };
  const suggestions = raw
    .slice(i + SUGGEST_MARKER.length)
    .split("|")
    .map((s) => s.replace(/^[\s\-\d.)•*]+/, "").trim())
    .filter((s) => s && s.length <= 140)
    .slice(0, 3);
  return { text: raw.slice(0, i).trim(), suggestions };
}

// For streaming: lets text through but holds back anything that could be the start of the marker.
function createMarkerFilter() {
  let full = "";
  let sent = 0;
  let hit = false;
  return {
    push(chunk) {
      full += chunk;
      if (hit) return "";
      const i = full.indexOf(SUGGEST_MARKER);
      let safeEnd;
      if (i !== -1) {
        hit = true;
        safeEnd = i;
      } else {
        // hold back a possible partial marker at the end
        safeEnd = full.length;
        for (let k = Math.min(SUGGEST_MARKER.length - 1, full.length); k > 0; k--) {
          if (SUGGEST_MARKER.startsWith(full.slice(full.length - k))) {
            safeEnd = full.length - k;
            break;
          }
        }
      }
      const out = full.slice(sent, safeEnd);
      sent = safeEnd;
      return out;
    },
    end() {
      const rest = hit ? "" : full.slice(sent);
      sent = full.length;
      return { rest, ...splitSuggestions(full) };
    },
  };
}

module.exports = {
  detectDepth, DEPTH_TOKENS,
  detectPersona, buildSystemPrompt, splitSuggestions, createMarkerFilter,
  timeContext, safeTimezone, SUGGEST_MARKER, PERSONAS,
};
