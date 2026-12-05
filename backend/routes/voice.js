const express = require("express");
const { fetchJson } = require("../services/http");

const router = express.Router();
const BASE = "https://api.sarvam.ai";

function key() {
  return process.env.SARVAM_API_KEY || "";
}
function isConfigured() {
  return Boolean(key());
}

router.use((req, res, next) => {
  if (!isConfigured()) {
    return res.status(503).json({ success: false, error: "Voice is not configured (set SARVAM_API_KEY)." });
  }
  next();
});

// POST /api/voice/tts  { text, language?: "hi-IN", speaker? }  -> { audio(base64 wav) }
router.post("/tts", async (req, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return res.status(400).json({ success: false, error: "text is required" });
    if (text.length > 2500) return res.status(400).json({ success: false, error: "text too long (max 2500)" });

    const body = {
      text,
      target_language_code: req.body?.language || "hi-IN",
    };
    if (process.env.SARVAM_TTS_MODEL) body.model = process.env.SARVAM_TTS_MODEL;
    if (req.body?.speaker || process.env.SARVAM_TTS_SPEAKER) {
      body.speaker = req.body?.speaker || process.env.SARVAM_TTS_SPEAKER;
    }

    const data = await fetchJson(
      `${BASE}/text-to-speech`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "api-subscription-key": key() },
        body: JSON.stringify(body),
      },
      60000
    );
    const audio = data.audios?.[0];
    if (!audio) return res.status(502).json({ success: false, error: "No audio returned." });
    res.json({ success: true, audio, mimeType: "audio/wav" });
  } catch (e) {
    console.error("TTS error:", e.message);
    res.status(502).json({ success: false, error: "Text-to-speech failed." });
  }
});

// POST /api/voice/stt  { audio: base64 or data URL, mimeType?, language? } -> { transcript }
router.post("/stt", async (req, res) => {
  try {
    let audio = String(req.body?.audio || "");
    let mime = String(req.body?.mimeType || "audio/wav");
    const m = audio.match(/^data:([^;]+);base64,(.*)$/s);
    if (m) {
      mime = m[1];
      audio = m[2];
    }
    if (!audio) return res.status(400).json({ success: false, error: "audio is required" });

    const buf = Buffer.from(audio, "base64");
    if (!buf.length || buf.length > 9 * 1024 * 1024) {
      return res.status(400).json({ success: false, error: "audio empty or larger than 9MB" });
    }

    const form = new FormData();
    form.append("file", new Blob([buf], { type: mime }), "audio");
    if (process.env.SARVAM_STT_MODEL) form.append("model", process.env.SARVAM_STT_MODEL);
    if (req.body?.language) form.append("language_code", req.body.language);

    const data = await fetchJson(
      `${BASE}/speech-to-text`,
      { method: "POST", headers: { "api-subscription-key": key() }, body: form },
      60000
    );
    res.json({ success: true, transcript: data.transcript || "", language: data.language_code || null });
  } catch (e) {
    console.error("STT error:", e.message);
    res.status(502).json({ success: false, error: "Speech-to-text failed." });
  }
});

module.exports = router;
module.exports.isConfigured = isConfigured;
