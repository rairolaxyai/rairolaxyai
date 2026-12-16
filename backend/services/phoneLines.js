// Line-command planner for the phone: ONE model call returns SEVERAL steps, one command per line.
// Idea and grammar adapted from Freefall (github.com/walidboulanouar/freefall, MIT): "one command per line, a line is executed
// as soon as it is complete", elements addressed as #N from the numbered screen table, lenient parser (bullets, fences, smart quotes),
// prose lines ignored, and a safety gate between the planner and the executor. Here the executor is the Android app (Accessibility).
//
//   launch "Instagram"        tap #N        longpress #N     type "text"        type #N "text"
//   swipe up|down|left|right  back | home | recents            wait MS            enter
//   call "name"  sms "name" "text"  alarm H M                  say "short reply"
//   ask "question for the user"   takeover "why"   done "summary"
const phoneAgent = require("./phoneAgent");

const MAX_BATCH = 6;
const CHANGES_SCREEN = new Set(["launch", "tap", "longpress", "swipe", "back", "home", "recents", "enter", "call", "sms", "alarm"]);
const STALE_OK = new Set(["type", "wait", "say", "done", "ask", "takeover", "enter"]); // allowed after the screen changed (no #N)

function clean(line) {
  return String(line || "")
    .replace(/[“”„]/g, '"').replace(/[‘’]/g, "'")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/`/g, "").trim();
}
function str(s) { const m = /^"([^"]*)"|^'([^']*)'/.exec(s.trim()); return m ? (m[1] ?? m[2]) : s.trim().replace(/^["']|["']$/g, ""); }

function parseLine(raw, ids) {
  let l = clean(raw); if (!l) return null;
  l = l.replace(/^(\w+)\s*\((.*)\)\s*$/, "$1 $2"); // tap(#3) -> tap #3
  const sp = l.indexOf(" "), verb = (sp < 0 ? l : l.slice(0, sp)).toLowerCase(), rest = sp < 0 ? "" : l.slice(sp + 1).trim();
  const alias = { open: "launch", start: "launch", click: "tap", press: "tap", long_press: "longpress", hold: "longpress", scroll: "swipe", finish: "done", confirm: "ask", take_over: "takeover", write: "type", input: "type", goback: "back" };
  const v = alias[verb] || verb;
  const idOf = s => { const m = /#(\d{1,3})\b/.exec(s); return m ? Number(m[1]) : null; };
  switch (v) {
    case "launch": { const app = str(rest); return app ? { cmd: "launch", app } : { error: "launch needs an app" }; }
    case "tap": case "longpress": {
      const id = idOf(rest); if (id === null) return { error: `${v} needs #N` };
      if (ids && !ids.has(id)) return { error: `#${id} is not on screen` };
      return { cmd: v, id };
    }
    case "type": {
      const id = idOf(rest); const text = str(rest.replace(/#\d+\s*/, ""));
      if (!text) return { error: "type needs text" };
      if (id !== null && ids && !ids.has(id)) return { error: `#${id} is not on screen` };
      return id === null ? { cmd: "type", text } : { cmd: "type", id, text };
    }
    case "swipe": { const d = /\b(up|down|left|right)\b/i.exec(rest); return d ? { cmd: "swipe", dir: d[1].toLowerCase() } : { error: "bad swipe" }; }
    case "back": case "home": case "recents": case "enter": return { cmd: v };
    case "wait": { const n = parseInt(rest, 10); return { cmd: "wait", ms: Math.max(200, Math.min(3000, Number.isFinite(n) ? n : 1000)) }; }
    case "call": { const n = str(rest); return n ? { cmd: "call", name: n } : { error: "call needs a name" }; }
    case "sms": { const m = /^("[^"]*"|'[^']*'|\S+)\s+(.*)$/.exec(rest); return m ? { cmd: "sms", name: str(m[1]), text: str(m[2]) } : { error: "sms needs name and text" }; }
    case "alarm": { const m = /(\d{1,2})\D+(\d{1,2})/.exec(rest); return m && +m[1] < 24 && +m[2] < 60 ? { cmd: "alarm", hour: +m[1], minute: +m[2] } : { error: "bad alarm" }; }
    case "say": return { cmd: "say", text: str(rest) };
    case "ask": return { cmd: "ask", text: str(rest) };
    case "takeover": return { cmd: "takeover", text: str(rest) };
    case "done": return { cmd: "done", text: str(rest) };
    default: return null; // prose
  }
}

/** parse model text into a safe, ordered batch. Returns {cmds, prose, dropped}. */
function parse(text, ui = []) {
  const ids = new Set((Array.isArray(ui) ? ui : []).map(n => Number(n.id)));
  const labels = new Map((Array.isArray(ui) ? ui : []).map(n => [Number(n.id), String(n.text || n.desc || n.hint || "")]));
  const cmds = [], prose = [], dropped = [];
  let changed = false;
  for (const raw of String(text || "").replace(/```[a-z]*/gi, "").split(/\r?\n/)) {
    const p = parseLine(raw, ids);
    if (p === null) { if (clean(raw)) prose.push(clean(raw)); continue; }
    if (p.error) { dropped.push(`${clean(raw)} (${p.error})`); continue; }
    // after something that changes the screen, element ids from the old table are stale: end the batch there
    if (changed && !STALE_OK.has(p.cmd)) { dropped.push(`${clean(raw)} (screen changed)`); break; }
    if (changed && p.id !== undefined) { dropped.push(`${clean(raw)} (stale #N)`); break; }
    if (p.id !== undefined) p.label = labels.get(p.id) || "";
    cmds.push(p);
    if (CHANGES_SCREEN.has(p.cmd)) changed = true;
    if (p.cmd === "done" || p.cmd === "ask" || p.cmd === "takeover") break;
    if (cmds.length >= MAX_BATCH) break;
  }
  return { cmds, prose, dropped };
}

/** safety gate: never let a batch run through a risky tap without the user's yes */
function gate(cmds, ctx) {
  const confirmed = (ctx.history || []).some(h => h && h.result === "confirmed");
  const out = [];
  for (const c of cmds) {
    if (c.cmd === "launch" && phoneAgent.DENY_APPS && phoneAgent.DENY_APPS.test(String(c.app))) { out.push({ cmd: "takeover", text: "Payment/bank app me main khud kuch nahi karta." }); break; }
    const risky = (c.cmd === "tap" || c.cmd === "longpress") && phoneAgent.SENSITIVE_ACTION && phoneAgent.SENSITIVE_ACTION.test(c.label || "");
    if (risky && !confirmed) { out.push({ cmd: "ask", text: `"${c.label}" दबाने से पहले आपकी हाँ चाहिए। आगे बढ़ूँ?` }); break; }
    if (c.cmd === "call" || c.cmd === "sms") { if (!confirmed) { out.push({ cmd: "ask", text: c.cmd === "call" ? `${c.name} को कॉल करूँ?` : `${c.name} को SMS भेजूँ?` }); break; } }
    out.push(c);
  }
  return out;
}

const SYSTEM = `You are the phone agent of Rairolaxy AI. You operate the user's Android phone to finish ONE goal. Each turn you get the goal, the current app, a numbered screen table (id, * clickable, ✎ editable, class, label) and the past steps with results.
Reply with a SHORT PLAN, ONE COMMAND PER LINE, no JSON, no explanation. At most 6 lines.
Commands: launch "App" | tap #N | longpress #N | type "text" | type #N "text" | swipe up|down|left|right | back | home | recents | enter | wait MS | call "name" | sms "name" "text" | alarm H M | say "short Hindi/Hinglish reply" | ask "question for the user" | takeover "why" | done "short Hindi/Hinglish summary".
Rules:
- #N must be an id from THIS table. After launch/tap/swipe/back the screen changes, so after those only use type, wait, enter, say, ask, done: the next turn shows you the new screen.
- To type into a field: tap #N on it first, then type "text" (or type #N "text" in one line), then enter if needed.
- Understand the goal, do not copy words literally. Prefer fewer, surer steps.
- Before anything that sends, posts, calls, pays, deletes or buys, use ask "..." and stop.
- Passwords, OTP, UPI PIN, payments, CAPTCHA, login: takeover "...". Never type them.
- If a past step says screen_unchanged or failed, do something different. If stuck, takeover.
- When the goal is finished, done "..." as the only line.`;

async function nextBatch(input, ask) {
  const { goal, app = "", ui = [], history = [] } = input || {};
  if (!goal || typeof goal !== "string") return { error: "goal is required" };
  if (history.length >= phoneAgent.MAX_STEPS) return { commands: [{ cmd: "takeover", text: "Kaafi steps ho gaye, ab aap sambhal lijiye." }], stopped: "step_limit" };
  if (phoneAgent.DENY_APPS.test(app)) return { commands: [{ cmd: "takeover", text: "Payment/bank app me main khud kuch nahi karta." }], stopped: "denied_app" };
  const tree = phoneAgent.compactTree(ui);
  if ((Array.isArray(ui) && ui.some(n => n && n.password)) || phoneAgent.SENSITIVE_SCREEN.test(tree))
    return { commands: [{ cmd: "takeover", text: "Yahan password/OTP/payment jaisa kuch hai, ye aap khud bharein." }], stopped: "sensitive_screen" };
  const hist = history.slice(-10).map((h, i) => `${i + 1}. ${typeof h.action === "string" ? h.action : JSON.stringify(h.action)}${h.result ? " -> " + h.result : ""}`).join("\n") || "(none)";
  const content = `GOAL: ${goal}\nCURRENT APP: ${app || "unknown"}\nPAST STEPS:\n${hist}\n\nSCREEN TABLE:\n${tree || "(empty)"}`;
  let parsed = null, problem = "";
  for (let attempt = 0; attempt < 2 && !(parsed && parsed.cmds.length); attempt++) {
    const out = await ask([{ role: "user", content: attempt ? content + `\n\nYour previous reply had no valid command (${problem}). Reply with commands only, one per line.` : content }], { systemPrompt: SYSTEM, maxTokens: 400, tier: "fast" });
    parsed = parse(out.answer, ui);
    problem = parsed.dropped[0] || parsed.prose[0] || "empty";
  }
  if (!parsed || !parsed.cmds.length) return { commands: [{ cmd: "takeover", text: "Mujhe agla step samajh nahi aaya." }], stopped: "invalid" };
  return { commands: gate(parsed.cmds, { history }), dropped: parsed.dropped };
}

module.exports = { parse, parseLine, gate, nextBatch, SYSTEM, MAX_BATCH };
