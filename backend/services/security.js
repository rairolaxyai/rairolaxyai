// Security headers, CORS, request logging and JSON error handling (no extra packages).
const crypto = require("crypto");

function securityHeaders(req, res, next) {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Strict-Transport-Security": "max-age=15552000; includeSubDomains",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Permissions-Policy": "camera=(), geolocation=()",
  });
  // API answers can hold private chats: never let a proxy or browser cache them.
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
}

function requestLogger(req, res, next) {
  const id = crypto.randomUUID().slice(0, 8);
  const started = Date.now();
  req.id = id;
  res.set("X-Request-Id", id);
  res.on("finish", () => {
    // Method, path (no query string, no body) and timing only: chats stay private.
    console.log(`[${id}] ${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`);
  });
  next();
}

// FRONTEND_URL can hold several origins separated by commas. Unset = allow all.
// Mobile apps send no Origin header, so they always pass.
function corsOptions() {
  const allowed = String(process.env.FRONTEND_URL || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  if (!allowed.length) return {};
  return {
    origin(origin, cb) {
      if (!origin || allowed.includes(origin)) return cb(null, true);
      cb(null, false);
    },
    maxAge: 600,
  };
}

function notFound(req, res) {
  res.status(404).json({ success: false, error: "Not found." });
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, error: "Invalid JSON body." });
  }
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: "Request is too large." });
  }
  console.error(`[${req.id || "-"}] Unhandled error:`, String(err?.message || err).slice(0, 300));
  if (res.headersSent) return res.end();
  res.status(500).json({ success: false, error: "Something went wrong." });
}

module.exports = { securityHeaders, requestLogger, corsOptions, notFound, errorHandler };
