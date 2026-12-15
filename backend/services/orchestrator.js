// AI Orchestrator: one pipeline for every request.
//   understand (typos/Hinglish/context) -> decide (phone action | tool | remember | schedule | answer)
//   -> confirm sensitive things -> execute -> verify -> stream -> remember context.
// Heavy work (research jobs) goes to the TaskStore worker, never into the conversation path.
const intent = require("../shared/intent");
const calc = require("./calc");
const { route } = require("./modelRouter");
const { parseWhen } = require("./schedule");
const { extractRemember, isForgetAll } = require("./memory");
const crypto = require("crypto");

const SENSITIVE = new Set(["whatsapp_message", "whatsapp_call", "phone_call", "sms", "emergency", "schedule_message", "schedule_call"]);
const REMIND = /(yaad\s*dila(?:na|ana|o|dena|do)?|याद\s*दिला(?:ना|ओ)?|remind\s+me|reminder|रिमाइंडर)/i;
const LIST_TASKS = /(mere|my)\s+(reminders?|tasks?|schedules?)|(reminders?|tasks?)\s+(dikhao|dikha do|list|batao)|रिमाइंडर\s+दिखाओ/i;
const CANCEL_ALL = /(sab|saare|all)\s+(reminders?|tasks?)\s+(cancel|hata|delete|band)/i;
const DAILY = /(roz|rozana|har\s*din|daily|every\s*day|रोज़|रोज|हर\s*दिन)/i;
const WEEKLY = /(har\s*(?:somvar|mangalvar|budhvar|guruvar|shukravar|shanivar|ravivar|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|weekly|every\s*week|हर\s*हफ्ते)/i;
const EVERY = /(?:har|every)\s*(\d+)\s*(minute|min|ghante|ghanta|hour|hours|मिनट|घंटे)/i;

function summaryOf(r) {
  const s = r.slots || {};
  switch (r.intent) {
    case "whatsapp_message": return `${s.name} को WhatsApp पर "${s.text}" भेजूँ?`;
    case "sms": return `${s.name} को SMS "${s.text}" भेजूँ?`;
    case "whatsapp_call": return `${s.name} को WhatsApp ${s.mode === "video" ? "वीडियो " : ""}कॉल करूँ?`;
    case "phone_call": return `${s.name} को कॉल करूँ?`;
    case "emergency": return `इमरजेंसी नंबर ${s.number} मिलाऊँ?`;
    case "schedule_message": return `${s.at} पर ${s.name} को "${s.text}" भेजने का काम लगाऊँ?`;
    case "schedule_call": return `${s.at} पर ${s.name} को कॉल करने का काम लगाऊँ?`;
  }
  return "ठीक है?";
}
function toAction(r) {
  const s = r.slots || {};
  switch (r.intent) {
    case "whatsapp_message": return { action: "wa_contact", args: { name: s.name, text: s.text, business: false, mode: "msg" } };
    case "whatsapp_call": return { action: "wa_contact", args: { name: s.name, mode: s.mode === "video" ? "video" : "voice", business: false } };
    case "phone_call": case "emergency": return { action: "call_direct", args: { name: s.name || s.number, number: s.number } };
    case "sms": return { action: "sms", args: { name: s.name, text: s.text } };
    case "open_app": return { action: "open_app", args: { name: s.app } };
    case "play_youtube": return { action: "yt_play", args: { query: s.query, n: 1 } };
    case "browse": return { action: "browse", args: { query: s.query || s.url || s.site } };
    case "alarm": return { action: "alarm", args: { hour: s.hour, minute: s.minute } };
    case "timer": return { action: "timer", args: { seconds: s.seconds } };
  }
  return null;
}

function createOrchestrator({ ask, stream, memory, tasks, metrics, extraFacts, env = process.env, now = () => Date.now() }) {
  async function answerWithModel(ctx, emit) {
    const r = route({ text: ctx.text, hasImage: ctx.hasImage, voice: ctx.voice, forceTier: ctx.forceTier }, env);
    emit({ type: "meta", route: r });
    if (r.unsupported) {
      const msg = `माफ़ कीजिए, ${r.unsupported.replace("_", " ")} अभी इस सर्वर पर चालू नहीं है (कोई मॉडल सेट नहीं है)।`;
      emit({ type: "token", text: msg }); metrics.inc("unsupported." + r.unsupported); return { text: msg, route: r };
    }
    let extra = []; if (extraFacts) { try { extra = (await extraFacts(ctx.userId)) || []; } catch { metrics.inc("memory.extra_failed"); } }
    const mems = memory.retrieve(ctx.userId, ctx.text, 4, extra);
    const hist = memory.history(ctx.userId, ctx.sid);
    let content = ctx.text;
    if (mems.length) content += `\n\n[What the user asked me to remember: ${mems.map(m => m.text).join(" | ")}]`;
    const messages = hist.concat([{ role: "user", content }]);
    const opts = { tier: r.tier, grounding: r.grounding, maxTokens: r.maxTokens };
    if (ctx.systemPrompt) opts.systemPrompt = ctx.systemPrompt;
    let text = "", first = null, model = null, sources = [];
    const t0 = now();
    const onTok = c => { if (first === null) { first = now() - t0; metrics.time("ttft", first); } text += c; emit({ type: "token", text: c }); };
    if (stream) {
      try { const o = await stream(messages, opts, onTok); model = o && o.model; sources = (o && o.sources) || []; }
      catch (e) { if (text) throw e; metrics.inc("stream.fallback"); }
    }
    if (!text) { const o = await ask(messages, opts); text = String(o.answer || ""); model = o.model; sources = o.sources || []; first = now() - t0; metrics.time("ttft", first); emit({ type: "token", text }); }
    if ((ctx.verify || env.ASSISTANT_VERIFY === "1") && r.tier === "smart" && text.length > 40) {
      try {
        const v = await ask([{ role: "user", content: `Question:\n${ctx.text}\n\nDraft answer:\n${text}\n\nCheck the draft for factual or arithmetic mistakes. If it is correct reply exactly OK. Otherwise reply with the corrected complete answer only.` }], { tier: "fast", maxTokens: r.maxTokens });
        const vt = String(v.answer || "").trim();
        if (vt && !/^ok\.?$/i.test(vt)) { metrics.inc("verify.corrected"); emit({ type: "correction", text: vt }); text = vt; } else metrics.inc("verify.ok");
      } catch { metrics.inc("verify.skipped"); }
    }
    return { text, route: r, model, sources, ttft: first };
  }

  async function handle(req, emit) {
    const t0 = now(); metrics.inc("requests");
    const ctx = { userId: req.userId, sid: req.sessionId, text: String(req.text || "").trim().slice(0, 4000), tz: Number.isFinite(Number(req.tzOffsetMin)) ? Number(req.tzOffsetMin) : 330, voice: !!req.voice, hasImage: !!req.hasImage, verify: !!req.verify, forceTier: req.forceTier, systemPrompt: req.systemPrompt };
    const sess = memory.session(ctx.userId, ctx.sid);
    const done = extra => { const ms = now() - t0; metrics.time("total", ms); emit(Object.assign({ type: "done", ms }, extra)); return extra; };
    const say = text => { emit({ type: "token", text }); memory.addTurn(ctx.userId, ctx.sid, "assistant", text); };
    try {
      // 0. answer to a pending confirmation
      if (req.confirmId) {
        const p = sess.pending;
        if (!p || p.id !== req.confirmId || p.exp < now()) { say("वो पुष्टि अब मान्य नहीं है, कृपया दोबारा बोलिए।"); return done({ kind: "confirm_expired" }); }
        sess.pending = null;
        if (!req.confirm) { say("ठीक है, रद्द कर दिया।"); metrics.inc("confirm.declined"); return done({ kind: "cancelled" }); }
        metrics.inc("confirm.accepted");
        if (p.schedule) {
          const t = tasks.add({ userId: ctx.userId, kind: "phone_action", title: p.summary, payload: { action: p.action }, runAt: p.schedule.atMs });
          emit({ type: "task", task: t }); say("काम लगा दिया।"); return done({ kind: "scheduled", taskId: t.id });
        }
        emit({ type: "action", action: p.action, verified: true }); return done({ kind: "action_confirmed" });
      }
      if (!ctx.text) { say("कुछ बोलिए, मैं सुन रहा हूँ।"); return done({ kind: "empty" }); }
      memory.addTurn(ctx.userId, ctx.sid, "user", ctx.text);

      // 1. memory commands
      if (isForgetAll(ctx.text)) { const n = memory.clear(ctx.userId); say(n ? `मैंने ${n} बातें भुला दीं।` : "मेरे पास आपकी कोई बात याद नहीं थी।"); return done({ kind: "memory_cleared" }); }
      const fact = extractRemember(ctx.text);
      if (fact) { try { const f = memory.add(ctx.userId, fact); emit({ type: "memory", fact: f }); say("ठीक है, याद रखूँगा।"); } catch (e) { say("ये मैं याद नहीं रख सकता: " + e.message); } return done({ kind: "memory_saved" }); }

      // 2. tasks: list / cancel
      if (CANCEL_ALL.test(ctx.text)) { let n = 0; for (const t of tasks.list(ctx.userId, { status: "pending" })) if (tasks.cancel(t.id, ctx.userId)) n++; say(`${n} काम रद्द किए।`); return done({ kind: "tasks_cancelled", n }); }
      if (LIST_TASKS.test(ctx.text)) { const l = tasks.list(ctx.userId, { status: "pending" }); emit({ type: "tasks", tasks: l }); say(l.length ? l.map(t => `• ${t.title}`).join("\n") : "कोई pending काम नहीं है।"); return done({ kind: "tasks_listed", n: l.length }); }

      // 3. reminders ("10 minute baad yaad dilana ki chai peeni hai", "roz subah 7 baje ...")
      if (REMIND.test(ctx.text)) {
        const when = parseWhen(ctx.text, new Date(now()), ctx.tz); const ev = ctx.text.match(EVERY);
        let repeat = null, runAt = when && when.atMs;
        if (ev) { const n = +ev[1], h = /ghant|hour|घंट/i.test(ev[2]); repeat = { type: "interval", everyMs: n * (h ? 3600000 : 60000) }; if (!runAt) runAt = now() + repeat.everyMs; }
        else if (DAILY.test(ctx.text)) repeat = { type: "daily" }; else if (WEEKLY.test(ctx.text)) repeat = { type: "weekly" };
        if (!runAt) { say("कब याद दिलाऊँ? जैसे \"10 मिनट बाद\" या \"कल सुबह 7 बजे\"।"); return done({ kind: "need_time" }); }
        const what = (when ? when.rest : ctx.text).replace(REMIND, " ").replace(DAILY, " ").replace(WEEKLY, " ").replace(EVERY, " ").replace(/\b(ki|ke liye|ko|me|mujhe|to|that)\b|कि|मुझे|को/gi, " ").replace(/\s+/g, " ").trim() || "रिमाइंडर";
        try {
          const t = tasks.add({ userId: ctx.userId, kind: "reminder", title: what, payload: { message: what }, runAt, repeat });
          emit({ type: "task", task: t }); say(`ठीक है, "${what}" ${repeat ? "बार-बार" : ""} याद दिला दूँगा।`); metrics.inc("tasks.created"); return done({ kind: "reminder", taskId: t.id });
        } catch (e) { say("रिमाइंडर नहीं लग सका: " + e.message); return done({ kind: "error" }); }
      }

      // 4. phone intents
      const r = intent.read(ctx.text);
      if (r && r.intent === "secret_refuse") { say("माफ़ कीजिए, OTP, पासवर्ड या PIN मैं किसी को नहीं भेजता — ये आपकी सुरक्षा के लिए है।"); metrics.inc("secret.refused"); return done({ kind: "refused" }); }
      if (r && r.intent !== "chat") {
        const isSched = /^schedule_/.test(r.intent);
        let action = null, schedule = null;
        if (isSched) {
          const w = parseWhen(r.when || "", new Date(now()), ctx.tz);
          if (!w) { say("समय समझ नहीं आया, दोबारा बताइए।"); return done({ kind: "need_time" }); }
          schedule = w; action = toAction({ intent: r.intent === "schedule_call" ? "phone_call" : "whatsapp_message", slots: r.slots });
        } else action = toAction(r);
        if (action) {
          emit({ type: "meta", route: { modality: "phone_action", intent: r.intent } });
          if (SENSITIVE.has(r.intent)) {
            const id = crypto.randomUUID(); const summary = summaryOf(r);
            sess.pending = { id, action, summary, schedule, exp: now() + 5 * 60000 };
            emit({ type: "confirm", id, summary, action, schedule: schedule ? { atMs: schedule.atMs } : null }); say(summary + " (हाँ / ना)");
            return done({ kind: "needs_confirmation", intent: r.intent });
          }
          emit({ type: "action", action }); say("ठीक है।"); metrics.inc("actions." + r.intent); return done({ kind: "action", intent: r.intent });
        }
      }

      // 5. instant calculator tool (+ cross-check)
      const ex = calc.extract(ctx.text);
      if (ex) {
        const v = calc.evaluate(ex), v2 = calc.evaluate("(" + ex.replace(/\s+/g, "") + ")");
        if (v === v2) { emit({ type: "tool", name: "calculator", input: ex, output: calc.fmt(v) }); say(`${ex} = ${calc.fmt(v)}`); metrics.inc("tools.calc"); return done({ kind: "calc", value: v }); }
      }

      // 6. normal answer
      const out = await answerWithModel(ctx, emit);
      memory.addTurn(ctx.userId, ctx.sid, "assistant", out.text);
      const prop = memory.propose(ctx.userId, ctx.text); if (prop && prop.status === "pending") emit({ type: "memory_proposal", fact: prop });
      return done({ kind: "answer", model: out.model, tier: out.route && out.route.tier, sources: out.sources, ttft: out.ttft });
    } catch (e) {
      metrics.inc("errors"); const msg = "अभी जवाब नहीं मिल पाया, थोड़ी देर बाद फिर कोशिश कीजिए।";
      emit({ type: "error", message: msg, detail: String(e.message || e).slice(0, 200) }); return done({ kind: "error" });
    }
  }
  return { handle, toAction, summaryOf };
}
module.exports = { createOrchestrator };
