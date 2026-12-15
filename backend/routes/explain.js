const express = require("express");
const { explain } = require("../services/explainer");
const { AnswerCache } = require("../services/cache");
const crypto = require("crypto");

function createExplainRouter({ ask, rateLimit, timeContext }) {
  const router = express.Router();
  const cache = new AnswerCache({ max: 300, ttlMs: 30 * 60 * 1000 }); // the same lesson is not generated twice
  const limited = rateLimit ? [rateLimit({ windowMs: 60000, max: 30 })] : [];

  // POST /api/explain { question, level: child|simple|normal|expert, language: hindi|hinglish|english, timezone }
  router.post("/api/explain", ...limited, async (req, res) => {
    const { question, level, language, timezone, image } = req.body || {};
    if (!question || typeof question !== "string" || question.length > 4000) {
      return res.status(400).json({ success: false, error: "question is required (max 4000 chars)" });
    }
    try {
      const t = timeContext ? timeContext(timezone) : { date: new Date().toDateString() };
      const attachments = typeof image === "string" && image.length > 100
        ? [{ mime: /^data:(image\/[a-z]+);/i.exec(image)?.[1] || "image/jpeg", data: image.replace(/^data:image\/[a-z]+;base64,/i, "") }]
        : undefined;
      const key = typeof image === "string" && image.length > 100 ? null : cache.key([question.trim().toLowerCase(), level || "", language || "", t.date]);
      const hit = key && cache.get(key);
      if (hit) return res.json({ success: true, cached: true, ...hit });
      const lesson = await explain({ question, level, language, today: t.date, attachments }, ask);
      if (lesson.error) return res.status(502).json({ success: false, error: lesson.error });
      if (key) cache.set(key, lesson);
      res.json({ success: true, ...lesson });
    } catch (error) {
      res.status(502).json({ success: false, error: "Explanation failed. Please try again." });
    }
  });

  return router;
}

module.exports = { createExplainRouter };
