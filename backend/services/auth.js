// Dependency-free auth helpers: scrypt password hashing and HS256 JWTs.
const crypto = require("crypto");

const TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

function secret() {
  return process.env.JWT_SECRET || "";
}

function isConfigured() {
  return secret().length >= 16;
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function signToken(user) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
    })
  );
  const sig = crypto.createHmac("sha256", secret()).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}

function verifyToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || !isConfigured()) return null;
  const expected = crypto.createHmac("sha256", secret()).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (!payload.sub || payload.exp < Date.now() / 1000) return null;
    return { id: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

// Sets req.user when a valid "Authorization: Bearer <token>" is sent.
// A token that is present but invalid is rejected with 401.
function attachUser(req, res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return next();
  const user = verifyToken(header.slice(7));
  if (!user) return res.status(401).json({ success: false, error: "Invalid or expired token." });
  req.user = user;
  next();
}

// When REQUIRE_AUTH=true, protected routes need a login. Otherwise they stay open
// (so the existing frontend keeps working until it sends tokens).
function requireAuthIfEnabled(req, res, next) {
  if (process.env.REQUIRE_AUTH === "true" && !req.user) {
    return res.status(401).json({ success: false, error: "Login required." });
  }
  next();
}

function resolveUserId(req, supplied) {
  if (req.user) return req.user.id;
  return String(supplied || "").trim();
}

module.exports = {
  isConfigured,
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  attachUser,
  requireAuthIfEnabled,
  resolveUserId,
};
