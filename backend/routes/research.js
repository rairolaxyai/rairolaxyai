const express = require("express");
const searxng = require("../services/searxng");
const crawl4ai = require("../services/crawl4ai");
const { fetchJson } = require("../services/http");

const router = express.Router();
const AGENT_URL = (process.env.AGENT_URL || "http://localhost:8100").replace(/\/+$/, "");

function fail(res, error) {
  const status = error.status && error.status >= 400 && error.status < 600 ? 502 : 400;
  res.status(status).json({ success: false, error: error.message });
}

// GET /api/search?q=...&limit=10&categories=general
router.get("/search", async (req, res) => {
  try {
    const out = await searxng.search(req.query.q, {
      limit: req.query.limit,
      categories: req.query.categories,
      language: req.query.language,
      timeRange: req.query.time_range,
    });
    res.json({ success: true, ...out });
  } catch (e) {
    fail(res, e);
  }
});

// POST /api/crawl  { urls: [...] }
router.post("/crawl", async (req, res) => {
  try {
    const results = await crawl4ai.crawl(req.body.urls || req.body.url, {
      maxChars: req.body.maxChars,
    });
    res.json({ success: true, results });
  } catch (e) {
    fail(res, e);
  }
});

// POST /api/agent/research  { question: "..." }  -> LangGraph agent service
router.post("/agent/research", async (req, res) => {
  try {
    const question = String(req.body.question || "").trim();
    if (!question) return res.status(400).json({ success: false, error: "question is required" });
    const out = await fetchJson(
      `${AGENT_URL}/research`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      },
      180000
    );
    res.json({ success: true, ...out });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = router;
