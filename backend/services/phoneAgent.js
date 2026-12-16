// One step of the phone agent loop (screenshot + UI tree + goal -> ONE next action).
// Action space follows Open-AutoGLM / Mobilerun (droidrun): the phone app executes, this server decides.
const ACTIONS = {
  launch_app: ["app"],
  open_intent: ["uri"],
  tap: [],            // {id} (UI-tree node) or {x,y} (0-1000 relative)
  long_press: [],
  double_tap: [],
  type_text: ["text"],
  swipe: ["direction"],   // up | down | left | right
  back: [], home: [], recents: [],
  wait: [],
  call_contact: ["name"],
  compose_sms: ["name", "text"],
  set_alarm: ["hour", "minute"],
  needs_confirmation: ["why"],
  take_over: ["why"],
  finish: ["message"]
};

const MAX_STEPS = 40;
const DENY_APPS = /(com\.android\.vending|\.bank|\.upi|paytm|phonepe|gpay|com\.google\.android\.apps\.nbu\.paisa|\.wallet|netbanking)/i;
const SENSITIVE_SCREEN = /(password|पासवर्ड|otp|एक बार|one[-\s]?time|upi\s*pin|\bpin\b|cvv|card number|पेमेंट|payment|pay now|checkout|bhugtan|भुगतान|captcha|verify (it'?s )?you)/i;
const SENSITIVE_ACTION = /(send|bhej|भेज|pay|buy|order|delete|remove|post|publish|submit|confirm|call|dial|transfer|purchase|हटा|खरीद)/i;

function validate(action) {
  if (!action || typeof action !== "object" || typeof action.action !== "string") return "no action";
  const spec = ACTIONS[action.action];
  if (!spec) return `unknown action ${action.action}`;
  for (const k of spec) if (action[k] === undefined || action[k] === "") return `${action.action} needs ${k}`;
  if (["tap", "long_press", "double_tap"].includes(action.action) && action.id === undefined && !(Number.isFinite(action.x) && Number.isFinite(action.y))) return "tap needs id or x,y";
  if (action.action === "swipe" && !["up", "down", "left", "right"].includes(action.direction)) return "bad swipe direction";
  if (action.action === "open_intent" && !/^(https:|tel:|smsto:|sms:|geo:|google\.navigation:|spotify:|mailto:|intent:)/i.test(String(action.uri))) return "blocked uri";
  if (action.action === "launch_app" && DENY_APPS.test(String(action.app))) return "app not allowed";
  return null;
}

function extractJson(text) {
  const t = String(text || "").replace(/```json|```/g, "");
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(t.slice(start, end + 1)); } catch { return null; }
}

function compactTree(nodes = []) {
  return (Array.isArray(nodes) ? nodes : []).slice(0, 120).map(n => {
    const label = String(n.text || n.desc || n.hint || "").slice(0, 60);
    return `${n.id}${n.clickable ? "*" : ""}${n.editable ? "✎" : ""} ${String(n.cls || "").split(".").pop()} "${label}"`;
  }).join("\n");
}

function loopDetected(history = []) {
  const last = history.slice(-3).map(h => JSON.stringify(h.action));
  return last.length === 3 && last[0] === last[1] && last[1] === last[2];
}

const SYSTEM = `You are the phone agent of Rairolaxy AI, like JARVIS: you operate the user's Android phone to finish ONE goal.
Each turn you get: the goal, the current app, a numbered UI tree (id, * = clickable, ✎ = editable, class, label), optionally a screenshot, and past actions.
Reply with ONE JSON object only: {"thought":"<very short>","action":"<name>", ...fields}.
Actions: launch_app{app}, open_intent{uri}, tap{id} or tap{x,y in 0-1000}, long_press, double_tap, type_text{text}, swipe{direction: up|down|left|right}, back, home, recents, wait, needs_confirmation{why}, take_over{why}, finish{message}.
Rules:
- Understand the goal, do not copy words literally. "play a song" without a song name is not a search for the word "song".
- Prefer tap by UI-tree id. type_text goes into the focused editable field: tap it first.
- Before anything that sends, posts, calls, pays, deletes or buys, use needs_confirmation with a short Hindi/Hinglish reason, and wait for the user's yes.
- Passwords, OTP, UPI PIN, payments, CAPTCHA, login: use take_over. Never type them.
- If the screen did not change after your action, try something different. If stuck, take_over.
- Messaging ANY contact (WhatsApp, Telegram, SMS, Instagram...): open the app, use its search, type the contact NAME exactly as the user said, open the matching chat, type the message, then needs_confirmation before the send button. Never assume one particular person or app version (WhatsApp or WhatsApp Business: use whichever is installed). If several contacts match, take_over and ask which one.
- When the goal is done, finish{message} with one short friendly Hinglish sentence.`;

// ask(messages, {systemPrompt, maxTokens, tier}) -> { answer }
async function nextStep(input, ask) {
  const { goal, app = "", ui = [], screenshot, history = [] } = input || {};
  if (!goal || typeof goal !== "string") return { error: "goal is required" };
  if (history.length >= MAX_STEPS) return { action: { action: "take_over", why: "Kaafi steps ho gaye, ab aap sambhal lijiye." }, stopped: "step_limit" };
  if (loopDetected(history)) return { action: { action: "take_over", why: "Main ek hi kaam baar baar kar raha hoon, aap dekh lijiye." }, stopped: "loop" };
  if (DENY_APPS.test(app)) return { action: { action: "take_over", why: "Payment/bank app me main khud kuch nahi karta." }, stopped: "denied_app" };

  const tree = compactTree(ui);
  if ((Array.isArray(ui) && ui.some(n => n && n.password)) || SENSITIVE_SCREEN.test(tree)) {
    return { action: { action: "take_over", why: "Yahan password/OTP/payment jaisa kuch hai, ye aap khud bharein." }, stopped: "sensitive_screen" };
  }

  const hist = history.slice(-8).map((h, i) => `${i + 1}. ${JSON.stringify(h.action)}${h.result ? " -> " + h.result : ""}`).join("\n") || "(none)";
  const text = `GOAL: ${goal}\nCURRENT APP: ${app || "unknown"}\nPAST ACTIONS:\n${hist}\n\nUI TREE:\n${tree || "(empty - use screenshot)"}`;
  const message = { role: "user", content: text };
  if (typeof screenshot === "string" && screenshot.length > 100) {
    const data = screenshot.replace(/^data:image\/[a-z]+;base64,/i, "");
    const mime = /^data:(image\/[a-z]+);/i.exec(screenshot)?.[1] || "image/jpeg";
    message.attachments = [{ mime, data }];
  }

  let action = null;
  let lastProblem = "";
  for (let attempt = 0; attempt < 2 && !action; attempt++) {
    const out = await ask([attempt ? { role: "user", content: text + `\n\nYour previous reply was invalid (${lastProblem}). Reply with valid JSON only.` , attachments: message.attachments } : message], {
      systemPrompt: SYSTEM, maxTokens: 700, tier: "fast"
    });
    const parsed = extractJson(out.answer);
    const problem = validate(parsed);
    if (!problem) action = parsed; else lastProblem = problem;
  }
  if (!action) return { action: { action: "take_over", why: "Mujhe agla step samajh nahi aaya." }, stopped: "invalid" };

  // Safety net: sensitive-sounding goals still need an explicit yes before the final tap.
  if (action.action === "tap" && SENSITIVE_ACTION.test(String(action.thought || "")) && !history.some(h => h.action?.action === "needs_confirmation" && h.result === "confirmed")) {
    return { action: { action: "needs_confirmation", why: String(action.thought).slice(0, 120) || "Is step se pehle aapki haan chahiye." }, pending: action };
  }
  return { action, thought: action.thought || "" };
}

module.exports = { nextStep, validate, extractJson, compactTree, ACTIONS, MAX_STEPS, DENY_APPS, SENSITIVE_SCREEN, SENSITIVE_ACTION };
