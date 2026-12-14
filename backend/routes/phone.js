const express = require("express");
const phoneCommand = require("../services/phoneCommand");
const phoneAgent = require("../services/phoneAgent");
const understandSvc = require("../services/understand");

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

  router.get("/api/phone/actions", (req, res) => {
    res.json({ success: true, maxSteps: phoneAgent.MAX_STEPS, actions: Object.keys(phoneAgent.ACTIONS) });
  });

  return router;
}

module.exports = { createPhoneRouter };
