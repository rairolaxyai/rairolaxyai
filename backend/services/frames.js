// One tolerant parser for screen / camera frames, shared by /api/vision and the call-mode bridge.
// Accepts a data URL ("data:image/jpeg;base64,...") or plain base64, standard or URL-safe,
// and trusts the file's own header bytes over whatever mime type the app claimed.

const MAX_BYTES = 8 * 1024 * 1024;
const MIN_BYTES = 200; // anything smaller is not a real picture

function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// Returns { mimeType, base64, bytes } or throws an Error with a message the app can show.
function normalizeFrame(input) {
  if (typeof input !== "string" || !input) throw new Error("Image is required.");

  let b64 = input.trim();
  const m = b64.match(/^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]*)$/i);
  if (m) b64 = m[2];

  b64 = b64.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error("Image is not valid base64.");
  }
  if (b64.length % 4 !== 0) b64 += "=".repeat(4 - (b64.length % 4));

  const buf = Buffer.from(b64, "base64");
  if (buf.length < MIN_BYTES) throw new Error("Image is empty or too small.");
  if (buf.length > MAX_BYTES) throw new Error("Image is too large (max 8 MB). Send a smaller frame.");

  const mimeType = sniff(buf);
  if (!mimeType) throw new Error("Image must be JPEG, PNG or WEBP.");

  return { mimeType, base64: b64, bytes: buf.length };
}

module.exports = { normalizeFrame, sniff };
