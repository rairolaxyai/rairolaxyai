const express = require("express");
const phoneCommand = require("../services/phoneCommand");
const phoneLines = require("../services/phoneLines");
const voiceSession = require("../services/voiceSession");
const phoneAgent = require("../services/phoneAgent");
const understandSvc = require("../services/understand");
const speech = require("../services/speechClient");

// ask(messages, options) -> { answer }   (Gemini helper from server.js)
function createPhoneRouter({ ask, rateLimit }) {
  const router = express.Router();
  const limited = rateLimit ? [rateLimit({ windowMs: 60000, max: 120, name: "phone" })] : [];

  // POST /api/phone/plan { text }  -> direct steps | clarify | agent goal | null (normal chat)
  router.post("/api/phone/plan", ...limited, (req, res) => {
    const text = String(req.body?.text || "");
    if (!text.trim()) return res.status(400).json({ success: false, error: "text is required" });
    const plan = phoneCommand.parse(text, { now: new Date(), tzOffsetMin: Number.isFinite(Number(req.body?.tzOffsetMin)) ? Number(req.body.tzOffsetMin) : 330 });
    res.json({ success: true, plan });
  });

  // POST /api/phone/understand { text } -> { intent:{intent,name,text,...,confidence,needsAsk} | null }
  // Used by the app only when the rule parser (/plan) did not recognise the sentence.
  router.post("/api/phone/understand", ...limited, async (req, res) => {
    const out = await understandSvc.understand(req.body?.text, ask);
    if (out.error) return res.status(400).json({ success: false, error: out.error });
    res.json({ success: true, ...out });
  });

  // POST /api/phone/miss { text } -> logs a command-like sentence the app could not understand ("[MISS] ...") so the vocabulary can be extended.
  // Text only (digits runs of 4+ already masked by the app), no user id, nothing stored; it is visible only in the server log.
  router.post("/api/phone/miss", ...limited, (req, res) => {
    const t = String(req.body?.text || "").replace(/\d{4,}/g, "#").replace(/[\r\n]+/g, " ").trim().slice(0, 120);
    if (t.length >= 3) console.log("[MISS]", t);
    res.json({ success: true });
  });

  // POST /api/speech/transcribe  (raw audio body, e.g. audio/webm or audio/wav; ?lang=hi optional)
  // Whisper -> text -> the same understanding pipeline. Needs SPEECH_SERVICE_URL (the Python service); otherwise 503.
  router.post("/api/speech/transcribe", ...limited, express.raw({ type: () => true, limit: "12mb" }), async (req, res) => {
    if (!speech.configured()) return res.status(503).json({ success: false, error: "speech service not configured" });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ success: false, error: "audio body is required" });
    const ext = /wav/.test(req.get("content-type") || "") ? "wav" : /mp4|m4a|aac/.test(req.get("content-type") || "") ? "m4a" : /ogg/.test(req.get("content-type") || "") ? "ogg" : "webm";
    const tr = await speech.transcribe(buf, "audio." + ext, /^[a-z]{2,3}$/.test(req.query.lang || "") ? req.query.lang : undefined);
    if (!tr || !tr.text) return res.status(502).json({ success: false, error: "could not transcribe" });
    const out = req.query.understand === "0" ? {} : await understandSvc.understand(tr.text, ask);
    res.json({ success: true, text: tr.text, lang: tr.lang, p: tr.p, sec: tr.sec, intent: out.intent || null, source: out.source });
  });

  // POST /api/phone/step { goal, app, ui:[...], screenshot?, history:[{action,result}] }
  router.post("/api/phone/step", ...limited, async (req, res) => {
    try {
      const out = await phoneAgent.nextStep(req.body || {}, ask);
      if (out.error) return res.status(400).json({ success: false, error: out.error });
      res.json({ success: true, ...out });
    } catch (error) {
      res.status(502).json({ success: false, error: "Phone agent could not decide the next step." });
    }
  });

  // POST /api/phone/command { session, text } -> hands-free voice session (remembers context): act | agent | intent | confirm | chat
  router.post("/api/phone/command", ...limited, async (req, res) => {
    try {
      const out = await voiceSession.handle(req.body || {}, ask);
      if (out.error) return res.status(400).json({ success: false, error: out.error });
      res.json({ success: true, ...out });
    } catch (error) { res.status(502).json({ success: false, error: "Could not process the command." }); }
  });

  // POST /api/phone/plan-lines { goal, app, ui:[...], history:[{action,result}] } -> { commands:[{cmd,...}] }  (several steps per model call)
  router.post("/api/phone/plan-lines", ...limited, async (req, res) => {
    try {
      const out = await phoneLines.nextBatch(req.body || {}, ask);
      if (out.error) return res.status(400).json({ success: false, error: out.error });
      res.json({ success: true, ...out });
    } catch (error) {
      res.status(502).json({ success: false, error: "Phone planner could not decide." });
    }
  });

  router.get("/api/phone/actions", (req, res) => {
    res.json({ success: true, maxSteps: phoneAgent.MAX_STEPS, actions: Object.keys(phoneAgent.ACTIONS) });
  });

  return router;
}

module.exports = { createPhoneRouter };
