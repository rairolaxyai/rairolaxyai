const express = require("express");
const memory = require("../services/memory");
const { rateLimit } = require("../services/ratelimit");
const authService = require("../services/auth");

const ID = /^[0-9a-fA-F-]{1,40}$/;

// getPool(): pg Pool or null.  isReady(): conversations tables exist.
function createExtrasRouter(getPool, isReady) {
  const router = express.Router();
  const limiter = rateLimit({ windowMs: 60000, max: 60 });

  const needDb = (req, res, next) =>
    getPool() && isReady()
      ? next()
      : res.status(503).json({ success: false, error: "Database is not ready." });

  const needLogin = (req, res, next) =>
    req.user ? next() : res.status(401).json({ success: false, error: "Login required." });

  // ---- memory (logged-in users only) ----
  router.get("/memory", limiter, needDb, needLogin, async (req, res) => {
    try {
      res.json({ success: true, memories: await memory.listMemories(getPool(), req.user.id) });
    } catch (e) {
      console.error("Memory list error:", e.message);
      res.status(500).json({ success: false, error: "Could not load memory." });
    }
  });

  router.post("/memory", limiter, needDb, needLogin, async (req, res) => {
    const fact = String(req.body?.fact || "").trim().replace(/\s+/g, " ").slice(0, 300);
    if (fact.length < 3) return res.status(400).json({ success: false, error: "fact is required." });
    try {
      res.status(201).json({ success: true, memory: await memory.addMemory(getPool(), req.user.id, fact) });
    } catch (e) {
      console.error("Memory add error:", e.message);
      res.status(500).json({ success: false, error: "Could not save memory." });
    }
  });

  router.delete("/memory", limiter, needDb, needLogin, async (req, res) => {
    try {
      await memory.clearMemories(getPool(), req.user.id);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ success: false, error: "Could not clear memory." });
    }
  });

  router.delete("/memory/:id", limiter, needDb, needLogin, async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id)) return res.status(400).json({ success: false, error: "Bad id." });
    try {
      const ok = await memory.deleteMemory(getPool(), req.user.id, req.params.id);
      res.status(ok ? 200 : 404).json({ success: ok });
    } catch (e) {
      res.status(500).json({ success: false, error: "Could not delete memory." });
    }
  });

  // ---- feedback (thumbs up/down) ----
  router.post("/feedback", rateLimit({ windowMs: 60000, max: 20 }), needDb, async (req, res) => {
    const rating = Number(req.body?.rating);
    if (![1, -1].includes(rating)) {
      return res.status(400).json({ success: false, error: "rating must be 1 or -1." });
    }
    try {
      await memory.ensureTables(getPool());
      await getPool().query(
        `INSERT INTO feedback (user_id, conversation_id, rating, comment) VALUES ($1,$2,$3,$4)`,
        [
          req.user?.id || null,
          req.body?.conversationId ? String(req.body.conversationId).slice(0, 40) : null,
          rating,
          req.body?.comment ? String(req.body.comment).slice(0, 1000) : null,
        ]
      );
      res.json({ success: true });
    } catch (e) {
      console.error("Feedback error:", e.message);
      res.status(500).json({ success: false, error: "Could not save feedback." });
    }
  });

  // ---- rename / delete a conversation ----
  router.patch("/conversations/:id", limiter, needDb, async (req, res) => {
    const userId = authService.resolveUserId(req, req.body?.userId);
    const title = String(req.body?.title || "").trim().slice(0, 200);
    if (!userId || !title) return res.status(400).json({ success: false, error: "userId and title are required." });
    if (!ID.test(req.params.id)) return res.status(400).json({ success: false, error: "Bad id." });
    try {
      const r = await getPool().query(
        `UPDATE conversations SET title=$1, updated_at=NOW() WHERE id=$2 AND user_id=$3 RETURNING *`,
        [title, req.params.id, userId]
      );
      if (!r.rows.length) return res.status(404).json({ success: false, error: "Conversation not found." });
      res.json({ success: true, conversation: r.rows[0] });
    } catch (e) {
      console.error("Rename error:", e.message);
      res.status(500).json({ success: false, error: "Could not rename." });
    }
  });

  router.delete("/conversations/:id", limiter, needDb, async (req, res) => {
    const userId = authService.resolveUserId(req, req.body?.userId || req.query.userId);
    if (!userId) return res.status(400).json({ success: false, error: "userId is required." });
    if (!ID.test(req.params.id)) return res.status(400).json({ success: false, error: "Bad id." });
    try {
      const r = await getPool().query(`DELETE FROM conversations WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
      res.status(r.rowCount ? 200 : 404).json({ success: r.rowCount > 0 });
    } catch (e) {
      console.error("Delete conversation error:", e.message);
      res.status(500).json({ success: false, error: "Could not delete." });
    }
  });

  return router;
}

module.exports = { createExtrasRouter };
