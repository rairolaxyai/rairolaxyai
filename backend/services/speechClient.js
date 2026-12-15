// Client for the separate Python speech service (../speech-service): Whisper STT, fastText language ID, AI4Bharat IndicTrans2.
// Disabled (every call resolves to null) unless SPEECH_SERVICE_URL is set, so the backend runs fine without it.
const URL_ = () => (process.env.SPEECH_SERVICE_URL || "").replace(/\/+$/, "");
const hdr = () => (process.env.SPEECH_TOKEN ? { "x-speech-token": process.env.SPEECH_TOKEN } : {});

function configured() { return !!URL_(); }

async function call(path, init, ms) {
  if (!configured()) return null;
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(URL_() + path, Object.assign({ signal: ac.signal }, init));
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; } finally { clearTimeout(t); }
}

// {lang:"ta", p:0.98, top:[...]}  (fastText lid.176 codes)
function detectLang(text) {
  return call("/lang", { method: "POST", headers: Object.assign({ "content-type": "application/json" }, hdr()), body: JSON.stringify({ text }) }, 1500);
}

// Indic language -> English (AI4Bharat IndicTrans2). null when the service or the model is off.
function translateToEnglish(text, src) {
  return call("/translate?src=" + encodeURIComponent(src), { method: "POST", headers: Object.assign({ "content-type": "application/json" }, hdr()), body: JSON.stringify({ text }) }, 6000);
}

// Whisper: audio bytes -> {text, lang, p, sec}
function transcribe(buf, filename = "audio.webm", language) {
  const fd = new FormData();
  fd.append("audio", new Blob([buf]), filename);
  if (language) fd.append("language", language);
  return call("/transcribe", { method: "POST", headers: hdr(), body: fd }, 25000);
}

const INDIC = new Set(["hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "or", "as", "ur", "ne", "sa", "sd", "ks", "mai", "gom"]);

module.exports = { configured, detectLang, translateToEnglish, transcribe, INDIC };
