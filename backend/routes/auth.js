const express = require("express");
const auth = require("../services/auth");
const { rateLimit } = require("../services/ratelimit");

// getPool: () => pg Pool | null  (server.js owns the pool)
function createAuthRouter(getPool) {
  const router = express.Router();
  let tableReady = false;

  async function ensureTable(pool) {
    if (tableReady) return;
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(100),
        email VARCHAR(255) UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );`);
    tableReady = true;
  }

  function guard(req, res, next) {
    if (!auth.isConfigured()) {
      return res.status(503).json({ success: false, error: "Auth is not configured (set JWT_SECRET, 16+ chars)." });
    }
    if (!getPool()) {
      return res.status(503).json({ success: false, error: "Database is not configured." });
    }
    next();
  }

  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
  const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 255;

  router.post("/signup", limiter, guard, async (req, res) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");
      const name = String(req.body?.name || "").trim().slice(0, 100) || null;
      if (!emailOk(email)) return res.status(400).json({ success: false, error: "Valid email required." });
      if (password.length < 8 || password.length > 200) {
        return res.status(400).json({ success: false, error: "Password must be 8-200 characters." });
      }
      const pool = getPool();
      await ensureTable(pool);
      const r = await pool.query(
        `INSERT INTO users (name, email, password_hash) VALUES ($1,$2,$3)
         ON CONFLICT (email) DO NOTHING RETURNING id, name, email`,
        [name, email, auth.hashPassword(password)]
      );
      if (!r.rows.length) return res.status(409).json({ success: false, error: "Email already registered." });
      const user = r.rows[0];
      res.status(201).json({ success: true, user, token: auth.signToken(user) });
    } catch (e) {
      console.error("Signup error:", e.message);
      res.status(500).json({ success: false, error: "Signup failed." });
    }
  });

  router.post("/login", limiter, guard, async (req, res) => {
    try {
      const email = String(req.body?.email || "").trim().toLowerCase();
      const password = String(req.body?.password || "");
      const pool = getPool();
      await ensureTable(pool);
      const r = await pool.query(`SELECT id, name, email, password_hash FROM users WHERE email=$1`, [email]);
      const row = r.rows[0];
      // Same error for unknown email and wrong password.
      if (!row || !auth.verifyPassword(password, row.password_hash)) {
        return res.status(401).json({ success: false, error: "Wrong email or password." });
      }
      const user = { id: row.id, name: row.name, email: row.email };
      res.json({ success: true, user, token: auth.signToken(user) });
    } catch (e) {
      console.error("Login error:", e.message);
      res.status(500).json({ success: false, error: "Login failed." });
    }
  });

  router.get("/me", (req, res) => {
    if (!req.user) return res.status(401).json({ success: false, error: "Not logged in." });
    res.json({ success: true, user: req.user });
  });

  return router;
}

module.exports = { createAuthRouter };
