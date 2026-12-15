// Chooses HOW a request is answered: which tier of the existing Gemini/NVIDIA/Inception chain,
// whether live web grounding is needed, and which modality. It never pretends a model exists:
// image / video / audio generation are reported as unavailable unless a provider is configured.
const HARD = /(prove|derive|step[- ]by[- ]step|explain (?:in detail|why)|compare|analy[sz]e|design|architecture|algorithm|optimi[sz]e|debug|proof|theorem|integral|derivative|equation|probability|strategy|essay|detailed|vistar|samjhao|samjha do|कारण|विस्तार|समझाओ|समझा दो|सिद्ध|हल करो|solve)/i;
const STRONG = /(prove|derive|proof|theorem|architecture|algorithm|integral|differential)/i;
const LIVE = /(today|aaj|आज|latest|news|khabar|ख़बर|खबर|score|price|rate|bhav|भाव|weather|mausam|मौसम|current|abhi|अभी|live|result|stock|ipl|\b20(2[5-9]|3\d)\b)/i;
const CODE = /(code|function|bug|error|stack ?trace|regex|sql|javascript|python|java\b|kotlin|html|css|api\b)/i;
const IMAGE_GEN = /(image|photo|picture|tasveer|तस्वीर|फोटो)\s*(bana|generate|create|draw)|(bana(?:o|do)|generate|create|draw)\s+(?:an?\s+)?(image|picture|photo|tasveer|तस्वीर)/i;
const VIDEO_GEN = /(video)\s*(bana|generate|create)|(bana(?:o|do)|generate|create)\s+(?:an?\s+)?video/i;
const AUDIO_GEN = /(song|gaana|गाना|music|jingle|voiceover)\s*(bana|generate|compose|create)|(bana(?:o|do)|generate|compose)\s+(?:an?\s+)?(song|gaana|music)/i;

function capabilities(env = process.env) {
  return {
    text: true,
    vision: Boolean(env.GEMINI_API_KEY),
    liveSearch: Boolean(env.GEMINI_API_KEY),
    speechToText: Boolean(env.SARVAM_API_KEY || env.GEMINI_API_KEY),
    textToSpeech: Boolean(env.SARVAM_API_KEY),
    realtimeVoice: Boolean(env.GEMINI_API_KEY),
    imageGeneration: Boolean(env.IMAGE_MODEL && env.GEMINI_API_KEY),
    videoGeneration: Boolean(env.VIDEO_MODEL && env.GEMINI_API_KEY),
    audioGeneration: false
  };
}

function route(input = {}, env = process.env) {
  const text = String(input.text || "").trim();
  const caps = capabilities(env);
  const words = text.split(/\s+/).filter(Boolean).length;
  const out = { modality: "text", tier: "default", grounding: false, maxTokens: 1500, reason: [], unsupported: null };

  if (input.hasImage) { out.modality = "vision"; out.tier = "smart"; out.reason.push("image attached"); if (!caps.vision) out.unsupported = "vision"; return out; }
  if (IMAGE_GEN.test(text)) { out.modality = "image_generation"; out.reason.push("asks to generate an image"); if (!caps.imageGeneration) out.unsupported = "image_generation"; return out; }
  if (VIDEO_GEN.test(text)) { out.modality = "video_generation"; out.reason.push("asks to generate a video"); if (!caps.videoGeneration) out.unsupported = "video_generation"; return out; }
  if (AUDIO_GEN.test(text)) { out.modality = "audio_generation"; out.reason.push("asks to generate audio"); out.unsupported = "audio_generation"; return out; }

  let score = 0;
  if (HARD.test(text)) { score += 2; out.reason.push("reasoning words"); }
  if (STRONG.test(text)) { score += 1; out.reason.push("needs deep reasoning"); }
  if (CODE.test(text)) { score += 1; out.reason.push("code topic"); }
  if (words > 40) { score += 1; out.reason.push("long question"); }
  if ((text.match(/\?/g) || []).length > 1) { score += 1; out.reason.push("several questions"); }
  if (/\d\s*[-+*/^]\s*\d/.test(text) && words > 8) { score += 1; out.reason.push("maths in a sentence"); }

  if (LIVE.test(text) && caps.liveSearch) { out.grounding = true; out.reason.push("needs fresh facts"); }
  if (input.voice) { out.maxTokens = 400; out.reason.push("voice reply kept short"); }

  if (score >= 3) { out.tier = "smart"; out.maxTokens = input.voice ? 600 : 3000; }
  else if (score === 0 && words <= 12 && !out.grounding) { out.tier = "fast"; out.maxTokens = input.voice ? 300 : 700; out.reason.push("short and simple"); }
  else if (score >= 1) out.tier = "default";
  if (input.forceTier && ["fast", "default", "smart"].includes(input.forceTier)) { out.tier = input.forceTier; out.reason.push("forced"); }
  return out;
}

module.exports = { route, capabilities };
