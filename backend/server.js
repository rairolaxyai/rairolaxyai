
const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
require("dotenv").config();

const researchRoutes = require("./routes/research");
const voiceRoutes = require("./routes/voice");
const { createAuthRouter } = require("./routes/auth");
const authService = require("./services/auth");
const { rateLimit } = require("./services/ratelimit");
const { buildWebContext } = require("./services/webcontext");
const liveService = require("./services/live");
const { compareModels, orderFor } = require("./services/modelrank");
const { tryInstant } = require("./services/instant");
const { AnswerCache } = require("./services/cache");
const answerCache = new AnswerCache();
const docqa = require("./services/docqa");
const browseService = require("./services/browse");
const phoneCommand = require("./services/phoneCommand");
const { createPhoneRouter } = require("./routes/phone");
const { createAssistantRouter } = require("./routes/assistant");
const { createExplainRouter } = require("./routes/explain");
const {
  detectPersona,
  buildSystemPrompt,
  splitSuggestions,
  createMarkerFilter,
  timeContext
} = require("./services/persona");
const { needsFresh, isNews, wantsSearch } = require("./services/freshness");
const { detectDepth, DEPTH_TOKENS } = require("./services/persona");
const security = require("./services/security");
const memoryService = require("./services/memory");
const { createExtrasRouter } = require("./routes/extras");
const { buildPanchangContext } = require("./services/panchangContext");
const { normalizeFrame } = require("./services/frames");
const searxngService = require("./services/searxng");
const crawl4aiService = require("./services/crawl4ai");

const app = express();
const PORT = process.env.PORT || 10000;

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(security.requestLogger);
app.use(security.securityHeaders);
app.use(cors(security.corsOptions()));
app.use(express.json({ limit: "12mb" }));
app.use(authService.attachUser);

// ==================================================
// CONFIGURATION
// ==================================================
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || "";
const INCEPTION_API_KEY = process.env.INCEPTION_API_KEY || "";

const GEMINI_MODEL = (process.env.GEMINI_MODEL || "auto").trim();
const NVIDIA_MODEL =
  process.env.NVIDIA_MODEL || "nvidia/nemotron-3-super-120b-a12b";

const GEMINI_URL =
  process.env.GEMINI_BASE_URL ||
  "https://generativelanguage.googleapis.com/v1beta/models";
const NVIDIA_URL =
  "https://integrate.api.nvidia.com/v1/chat/completions";
const INCEPTION_URL = "https://api.inceptionlabs.ai/v1";

const GEMINI_CACHE_TIME = 10 * 60 * 1000;

const SYSTEM_PROMPT = `
You are Rairolaxy AI, the official AI assistant created by Rairolaxy.
Your identity is always Rairolaxy AI.
Never introduce yourself as Gemini, NVIDIA, Nemotron or Inception.
These are internal AI providers only.
Be genuinely helpful, accurate and a pleasure to talk to: curious, warm, quick-witted and clear.
Never invent facts, names, links, numbers, headlines or quotes. If you are not sure, say so plainly.
Never claim camera or screen access unless content was supplied.
`;

const VISION_PROMPT = `
You are Rairolaxy AI.
Analyze only the supplied image.
Describe only what is actually visible.
Do not claim continuous live video access.
If the image is a phone screen, it can show ANY app or the home screen, not one particular app:
name the app or screen you can recognise from its interface, read the on-screen text, and help with what is shown.
Answer in the user's language.
`;

// ==================================================
// DATABASE
// ==================================================
let pool = null;
let databaseReady = false;

if (process.env.DATABASE_URL) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL.includes("localhost")
      ? false
      : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });

  pool.on("error", error => {
    console.error("Database pool error:", safeError(error));
  });
}

async function initializeDatabase() {
  if (!pool) {
    console.log("DATABASE_URL not configured. Database disabled.");
    return;
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS conversations (
        id BIGSERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT DEFAULT 'New Chat',
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS messages (
        id BIGSERIAL PRIMARY KEY,
        conversation_id BIGINT NOT NULL
          REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        provider TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_user
        ON conversations(user_id);

      CREATE INDEX IF NOT EXISTS idx_messages_conversation
        ON messages(conversation_id);
    `);

    databaseReady = true;
    console.log("PostgreSQL database connected.");
  } catch (error) {
    databaseReady = false;
    console.error("Database initialization error:", safeError(error));
  }
}

// ==================================================
// HELPERS
// ==================================================
function safeError(error) {
  return String(error?.message || error)
    .replace(/key=[^&\s]+/gi, "key=[REDACTED]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED]")
    .replace(/nvapi-[A-Za-z0-9_-]{10,}/g, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .slice(0, 700);
}

async function requestJson(url, options = {}, timeout = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });

    const raw = await response.text();
    let data = {};

    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(`Invalid JSON response: HTTP ${response.status}`);
    }

    if (!response.ok) {
      const error = new Error(
        data?.error?.message ||
        data?.message ||
        `API request failed: HTTP ${response.status}`
      );

      error.status = response.status;
      try { error.detailsText = JSON.stringify(data?.error?.details || "").slice(0, 3000); } catch { }
      throw error;
    }

    return data;
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("AI request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function getText(content) {
  if (typeof content === "string") return content.trim();

  if (Array.isArray(content)) {
    return content.map(item =>
      typeof item === "string"
        ? item
        : typeof item?.text === "string"
          ? item.text
          : ""
    ).join("").trim();
  }

  return "";
}

function normalizeMessages(body = {}) {
  const messages = [];
  const history = Array.isArray(body.messages)
    ? body.messages.slice(-30)
    : [];

  for (const item of history) {
    if (!item || !["user", "assistant"].includes(item.role)) {
      continue;
    }

    const content = getText(item.content);
    if (!content) continue;

    if (content.length > 20000) {
      throw new Error("Message is too long.");
    }

    messages.push({ role: item.role, content });
  }

  const message =
    typeof body.message === "string" ? body.message.trim() : "";

  if (message) {
    if (message.length > 20000) {
      throw new Error("Message is too long.");
    }

    const last = messages[messages.length - 1];

    if (!last || last.role !== "user" || last.content !== message) {
      messages.push({ role: "user", content: message });
    }
  }

  if (!messages.length) {
    throw new Error("Please provide a message.");
  }

  if (messages[messages.length - 1].role !== "user") {
    throw new Error("The last message must be from the user.");
  }

  return messages;
}

function makeGeminiContents(messages) {
  const contents = [];

  for (const message of messages) {
    const role = message.role === "assistant" ? "model" : "user";
    const previous = contents[contents.length - 1];

    if (previous && previous.role === role) {
      previous.parts[0].text += "\n\n" + message.content;
    } else {
      contents.push({
        role,
        parts: [{ text: message.content }]
      });
    }
    // Optional files (e.g. an official PDF) travel with the message as inlineData.
    if (Array.isArray(message.attachments)) {
      const target = contents[contents.length - 1];
      for (const a of message.attachments) {
        if (a && a.mime && a.data) target.parts.push({ inlineData: { mimeType: a.mime, data: a.data } });
      }
    }
  }

  while (contents.length && contents[0].role !== "user") {
    contents.shift();
  }

  return contents;
}

// ==================================================
// GEMINI AUTOMATIC MODEL DISCOVERY
// ==================================================
let geminiModelCache = [];
let geminiModelCacheTime = 0;

function isGeneralGeminiModel(modelName) {
  const name = String(modelName || "").toLowerCase();

  const excluded = [
    "embedding",
    "aqa",
    "imagen",
    "veo",
    "tts",
    "audio",
    "speech",
    "transcribe",
    "robotics",
    "computer-use",
    "computer_use",
    "native-audio",
    "image",
    "live",
    "dialog"
  ];

  if (excluded.some(part => name.includes(part))) {
    return false;
  }

  return name.startsWith("gemini-");
}

function modelPriority(name) {
  const value = name.toLowerCase();

  if (value.includes("flash") && value.includes("lite")) return 2;
  if (value.includes("flash")) return 1;
  if (value.includes("pro")) return 3;

  return 4;
}

// If Google Search keeps being rejected, stop asking for it for a while (faster replies).
let groundingBlockedUntil = 0;

// Models that just failed are skipped for a while so replies stay fast.
const modelCooldown = new Map();

// How long a failed model should be skipped. Free-tier day quotas (the usual cause of slow answers)
// are skipped until they reset instead of being retried on every request.
function cooldownMs(error) {
  const status = error?.status;
  const text = `${error?.message || ""} ${error?.detailsText || ""}`;
  if (status === 404 || status === 403 || status === 410) return 30 * 60 * 1000;
  if (status === 429 || /quota|rate.?limit|resource.?exhausted/i.test(text)) {
    const delay = text.match(/"retryDelay":"(\d+(?:\.\d+)?)s"/);
    if (delay) return Math.min(20 * 3600 * 1000, Number(delay[1]) * 1000 + 5000);
    const human = text.match(/retry in\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:([\d.]+)s)?/i);
    if (human && (human[1] || human[2] || human[3])) {
      return Math.min(20 * 3600 * 1000, ((+human[1] || 0) * 3600 + (+human[2] || 0) * 60 + (+human[3] || 0)) * 1000 + 5000);
    }
    if (/PerDay|per day|limit: 0/i.test(text)) return 6 * 3600 * 1000;
    return 90 * 1000;
  }
  return 2 * 60 * 1000;
}

function markModelBad(model, error) {
  modelCooldown.set(model, Date.now() + cooldownMs(error));
}

// Never fall back to "try every model" when all are cooling down: that is what made answers take 30+ seconds.
function usableModels(models) {
  const now = Date.now();
  const ok = models.filter(m => (modelCooldown.get(m) || 0) < now);
  if (ok.length) return ok;
  return [...models].sort((a, b) => (modelCooldown.get(a) || 0) - (modelCooldown.get(b) || 0)).slice(0, 2);
}

const lastGoodModel = new Map(); // tier -> model that answered last
function preferLastGood(models, tier) {
  const g = lastGoodModel.get(tier);
  return g && models.includes(g) ? [g, ...models.filter(m => m !== g)] : models;
}

async function getAvailableGeminiModels(forceRefresh = false) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const cacheValid =
    geminiModelCache.length > 0 &&
    Date.now() - geminiModelCacheTime < GEMINI_CACHE_TIME;

  if (!forceRefresh && cacheValid) {
    return geminiModelCache;
  }

  const discovered = [];
  let pageToken = "";

  try {
  do {
    const params = new URLSearchParams({
      pageSize: "1000"
    });

    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const data = await requestJson(
      `${GEMINI_URL}?${params.toString()}&key=${encodeURIComponent(GEMINI_API_KEY)}`,
      { method: "GET" },
      30000
    );

    for (const model of data.models || []) {
      const methods = model.supportedGenerationMethods || [];

      if (
        model.name &&
        methods.includes("generateContent")
      ) {
        const name = model.name.replace(/^models\//, "");

        if (isGeneralGeminiModel(name)) {
          discovered.push(name);
        }
      }
    }

    pageToken = data.nextPageToken || "";
  } while (pageToken);
  } catch (error) {
    // Google's model list is down: keep using the last good list.
    if (geminiModelCache.length) {
      console.error("Model discovery failed, using cached list:", safeError(error));
      return geminiModelCache;
    }
    throw error;
  }

  const unique = [...new Set(discovered)];

  if (!unique.length) {
    throw new Error(
      "No compatible Gemini chat models found for this API key."
    );
  }

  unique.sort(compareModels);

  if (
    GEMINI_MODEL &&
    GEMINI_MODEL.toLowerCase() !== "auto" &&
    unique.includes(GEMINI_MODEL)
  ) {
    unique.splice(unique.indexOf(GEMINI_MODEL), 1);
    unique.unshift(GEMINI_MODEL);
  }

  geminiModelCache = unique;
  geminiModelCacheTime = Date.now();

  console.log(
    "Gemini compatible models discovered:",
    unique.length
  );

  return unique;
}

// ==================================================
// GEMINI CHAT
// ==================================================
function groundingSources(data) {
  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = new Set();
  const out = [];

  for (const chunk of chunks) {
    const url = chunk?.web?.uri;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({ n: out.length + 1, title: chunk.web.title || url, url });
  }

  return out;
}

const thinkRejected = new Set(); // models that returned 400 for thinkingConfig: never send it again
function geminiBody(contents, systemPrompt, grounding, maxTokens = 3072, model = "", tier = "default") {
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: { temperature: 0.8, maxOutputTokens: maxTokens }
  };
  // Fast tier on flash models: do not let the model "think" for 10+ seconds on a simple command.
  if (tier === "fast" && /flash/i.test(model) && !/pro/i.test(model) && !thinkRejected.has(model)) {
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  // Google Search grounding: lets Gemini fetch live information itself.
  if (grounding) body.tools = [{ google_search: {} }];

  return body;
}

async function askGemini(messages, options = {}) {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const systemPrompt = options.systemPrompt || SYSTEM_PROMPT;
  const grounding = Boolean(options.grounding);
  const tier = options.tier || "default";
  const models = preferLastGood(orderFor(usableModels(await getAvailableGeminiModels()), tier), tier);
  const contents = makeGeminiContents(messages);
  const failures = [];

  for (const model of models) {
    try {
      console.log("Trying Gemini:", model, grounding ? "(grounded)" : "");

      const data = await requestJson(
        `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(geminiBody(contents, systemPrompt, grounding, options.maxTokens, model, tier))
        },
        options.maxTokens > 4000 ? 90000 : grounding ? 45000 : 30000
      ).catch(async (err) => {
        // A model that does not accept thinkingConfig: remember it and retry the same model once, plainly.
        if (err?.status === 400 && /thinking/i.test(`${err.message} ${err.detailsText || ""}`) && !thinkRejected.has(model)) {
          thinkRejected.add(model);
          return requestJson(
            `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
            { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(geminiBody(contents, systemPrompt, grounding, options.maxTokens, model, tier)) },
            options.maxTokens > 4000 ? 90000 : grounding ? 45000 : 30000
          );
        }
        throw err;
      });

      const answer = getText(data?.candidates?.[0]?.content?.parts);

      if (!answer) {
        throw new Error("Gemini returned an empty answer.");
      }

      console.log("Gemini success:", model);
      if (!grounding) lastGoodModel.set(tier, model);

      return { answer, model, sources: groundingSources(data) };
    } catch (error) {
      const reason = safeError(error);
      console.error(`Gemini model failed (${model}):`, reason);
      // A rejected search tool says nothing about the model itself.
      if (!grounding || cooldownMs(error) > 5 * 60 * 1000) markModelBad(model, error);
      failures.push({ model, error: reason });

      // Do not burn through every model on a bad key or quota problem.
      // (Grounded requests give up sooner: we retry without search anyway.)
      if (failures.length >= (grounding ? 2 : 6)) break;
    }
  }

  const error = new Error(
    `${failures.length} Gemini model attempts failed.`
  );

  error.failures = failures;
  throw error;
}

// Streams tokens from the first Gemini model that accepts the request.
// Throws before any token if no model works; after tokens start, errors propagate.
async function streamGemini(messages, options, onToken) {
  const systemPrompt = options.systemPrompt || SYSTEM_PROMPT;
  const grounding = Boolean(options.grounding);
  const models = orderFor(usableModels(await getAvailableGeminiModels()), options.tier || "default");
  const contents = makeGeminiContents(messages);
  let lastError = null;

  for (const model of models.slice(0, 6)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    let started = false;

    try {
      const response = await fetch(
        `${GEMINI_URL}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(geminiBody(contents, systemPrompt, grounding, options.maxTokens)),
          signal: controller.signal
        }
      );

      if (!response.ok || !response.body) {
        const text = await response.text().catch(() => "");
        throw new Error(`HTTP ${response.status} ${text.slice(0, 150)}`);
      }

      const decoder = new TextDecoder();
      let buffer = "";
      let sources = [];

      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith("data:")) continue;

          let event;
          try {
            event = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }

          const text = getText(event?.candidates?.[0]?.content?.parts);
          if (text) {
            started = true;
            onToken(text);
          }

          const found = groundingSources(event);
          if (found.length) sources = found;
        }
      }

      if (!started) throw new Error("Empty stream.");

      return { model, sources };
    } catch (error) {
      lastError = error;
      console.error(`Gemini stream failed (${model}):`, safeError(error));
      if (!grounding) markModelBad(model, error);
      // A model that already sent text cannot be replaced mid-answer.
      if (started) throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new Error("Streaming failed.");
}

// ==================================================
// NVIDIA FALLBACK
// ==================================================
const NVIDIA_FALLBACK_MODELS = [
  NVIDIA_MODEL,
  "meta/llama-3.3-70b-instruct",
  "nvidia/llama-3.3-nemotron-super-49b-v1",
  "meta/llama-3.1-70b-instruct"
].filter((m, i, a) => m && a.indexOf(m) === i);
let nvidiaGood = "";

async function askNvidia(messages, systemPrompt = SYSTEM_PROMPT, maxTokens = 2048) {
  if (!NVIDIA_API_KEY) {
    throw new Error("NVIDIA_API_KEY is not configured.");
  }

  const order = nvidiaGood ? [nvidiaGood, ...NVIDIA_FALLBACK_MODELS.filter(m => m !== nvidiaGood)] : NVIDIA_FALLBACK_MODELS;
  let lastError = null;

  for (const model of order) {
    if ((modelCooldown.get("nvidia:" + model) || 0) > Date.now()) continue;
    try {
      const data = await requestJson(
        NVIDIA_URL,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${NVIDIA_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages: [{ role: "system", content: systemPrompt }, ...messages],
            temperature: 0.7,
            max_tokens: Math.min(maxTokens, 4096),
            stream: false
          })
        },
        45000
      );
      const answer = getText(data?.choices?.[0]?.message?.content);
      if (!answer) throw new Error("NVIDIA returned an empty answer.");
      nvidiaGood = model;
      return answer;
    } catch (error) {
      lastError = error;
      modelCooldown.set("nvidia:" + model, Date.now() + cooldownMs(error));
      console.error(`NVIDIA model failed (${model}):`, safeError(error));
    }
  }

  throw lastError || new Error("NVIDIA failed.");
}

// ==================================================
// GEMINI VISION
// CAMERA + SCREEN FRAME ANALYSIS
// ==================================================
async function askGeminiVision(images, prompt, source = "screen") {
  if (!GEMINI_API_KEY) {
    throw new Error("Vision requires GEMINI_API_KEY.");
  }

  const frames = (Array.isArray(images) ? images : [images]).map(normalizeFrame);
  const parts = [
    {
      text:
        (prompt || "Describe what is visible in this image.") +
        (frames.length > 1
          ? `\n\nThere are ${frames.length} ${source} frames, oldest first. Compare them if the question is about what changed.`
          : "")
    }
  ];

  frames.forEach((frame, index) => {
    if (frames.length > 1) parts.push({ text: `Frame ${index + 1} of ${frames.length}:` });
    parts.push({ inlineData: { mimeType: frame.mimeType, data: frame.base64 } });
  });

  const models = usableModels(await getAvailableGeminiModels()).slice(0, 6);
  const failures = [];

  for (const model of models) {
    try {
      console.log("Trying Gemini vision:", model);

      const data = await requestJson(
        `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: VISION_PROMPT }]
            },
            contents: [{ role: "user", parts }],
            generationConfig: {
              temperature: 0.4,
              maxOutputTokens: 4096
            }
          })
        },
        45000
      );

      const answer = getText(
        data?.candidates?.[0]?.content?.parts
      );

      if (!answer) {
        throw new Error("Gemini returned an empty vision answer.");
      }

      return { answer, model };
    } catch (error) {
      const reason = safeError(error);

      console.error(
        `Gemini vision failed (${model}):`,
        reason
      );

      markModelBad(model, error);
      failures.push({ model, error: reason });
    }
  }

  const error = new Error(
    "All discovered Gemini models failed to analyze this image."
  );

  error.failures = failures;
  throw error;
}

// ==================================================
// INCEPTION HELPER
// ==================================================
async function inceptionRequest(path, body = null, method = "GET") {
  if (!INCEPTION_API_KEY) {
    const error = new Error("INCEPTION_API_KEY is not configured.");
    error.status = 503;
    throw error;
  }

  const options = {
    method,
    headers: {
      Authorization: `Bearer ${INCEPTION_API_KEY}`,
      "Content-Type": "application/json"
    }
  };

  if (body) {
    options.body = JSON.stringify(body);
  }

  return requestJson(
    `${INCEPTION_URL}${path}`,
    options,
    120000
  );
}


const INCEPTION_MODELS = ["mercury-2", "mercury", "mercury-coder"];
let inceptionGood = "";
let inceptionListed = false;
let inceptionModels = INCEPTION_MODELS;
async function askInceptionChat(messages, systemPrompt = SYSTEM_PROMPT, maxTokens = 2048) {
  if (!INCEPTION_API_KEY) throw new Error("INCEPTION_API_KEY is not configured.");
  if (!inceptionListed) {
    inceptionListed = true;
    try {
      const list = await inceptionRequest("/models");
      const ids = (list?.data || []).map(m => String(m.id || "")).filter(id => /mercury/i.test(id) && !/coder|edit|fim/i.test(id));
      if (ids.length) inceptionModels = [...ids, ...INCEPTION_MODELS.filter(m => !ids.includes(m))];
    } catch { /* keep the static list */ }
  }
  const order = inceptionGood ? [inceptionGood, ...inceptionModels.filter(m => m !== inceptionGood)] : inceptionModels;
  let lastError = null;
  for (const model of order) {
    if ((modelCooldown.get("inception:" + model) || 0) > Date.now()) continue;
    try {
      const data = await inceptionRequest("/chat/completions", {
        model,
        messages: [{ role: "system", content: systemPrompt }, ...messages.map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "") }))],
        max_tokens: Math.min(maxTokens, 4096),
        temperature: 0.7
      }, "POST");
      const answer = getText(data?.choices?.[0]?.message?.content);
      if (!answer) throw new Error("Inception returned an empty answer.");
      inceptionGood = model;
      return answer;
    } catch (error) {
      lastError = error;
      modelCooldown.set("inception:" + model, Date.now() + cooldownMs(error));
      console.error(`Inception model failed (${model}):`, safeError(error));
    }
  }
  throw lastError || new Error("Inception failed.");
}

// ==================================================
// HEALTH CHECK
// ==================================================
app.get("/", (req, res) => {
  res.json({
    success: true,
    app: "Rairolaxy AI",
    message: "Rairolaxy AI backend is running."
  });
});

app.get("/health", (req, res) => {
  res.json({
    success: true,
    app: "Rairolaxy AI",
    status: "healthy",
    version: require("./package.json").version,
    uptimeSeconds: Math.round(process.uptime()),
    aiConfigured: Boolean(
      GEMINI_API_KEY || NVIDIA_API_KEY
    ),
    databaseConfigured: Boolean(pool),
    databaseReady,
    primaryProvider: "Gemini",
    fallbackProvider: "NVIDIA",
    providers: {
      geminiConfigured: Boolean(GEMINI_API_KEY),
      nvidiaConfigured: Boolean(NVIDIA_API_KEY),
      inceptionConfigured: Boolean(INCEPTION_API_KEY)
    },
    models: {
      gemini: GEMINI_MODEL,
      nvidia: NVIDIA_MODEL
    }
  });
});

// ==================================================
// API STATUS
// ==================================================
app.get("/api/status", (req, res) => {
  res.json({
    success: true,
    app: "Rairolaxy AI",
    identity: "Rairolaxy AI",
    primaryProvider: "Gemini",
    fallbackProvider: "NVIDIA",
    databaseReady,
    providers: {
      gemini: {
        configured: Boolean(GEMINI_API_KEY),
        model: GEMINI_MODEL
      },
      nvidia: {
        configured: Boolean(NVIDIA_API_KEY),
        model: NVIDIA_MODEL
      },
      inception: {
        configured: Boolean(INCEPTION_API_KEY)
      }
    }
  });
});

// ==================================================
// SEARCH / CRAWL / RESEARCH AGENT
// GET /api/search, POST /api/crawl, POST /api/agent/research
// ==================================================
app.use("/api/auth", createAuthRouter(() => pool));
app.use(
  ["/api/search", "/api/crawl", "/api/agent"],
  authService.requireAuthIfEnabled,
  rateLimit({ windowMs: 60000, max: 20 })
);
app.use(
  "/api/voice",
  authService.requireAuthIfEnabled,
  rateLimit({ windowMs: 60000, max: 20 }),
  voiceRoutes
);
app.use("/api/conversations", authService.requireAuthIfEnabled);
app.use(["/api/memory", "/api/feedback"], authService.requireAuthIfEnabled);

// Chat and vision cost real money: limit them per user / IP.
app.use(["/api/chat", "/api/vision"], rateLimit({ windowMs: 60000, max: 60 }));
app.use("/api/conversations", rateLimit({ windowMs: 60000, max: 120 }));

// The Inception routes spend the server's own paid key: login (when required),
// a rate limit, and no streaming / huge outputs.
app.use(
  "/api/providers/inception",
  authService.requireAuthIfEnabled,
  rateLimit({ windowMs: 60000, max: 20 }),
  (req, res, next) => {
    if (req.method === "POST" && req.body && typeof req.body === "object") {
      delete req.body.stream;
      const max = Number(req.body.max_tokens);
      if (!Number.isFinite(max) || max > 4096) req.body.max_tokens = 4096;
    }
    next();
  }
);

app.use("/api", createExtrasRouter(() => pool, () => databaseReady));
app.use("/api", researchRoutes);
// Read any page like a browser (JS pages too) and list its links. POST /api/browse {url, links?:bool}
app.post("/api/browse", rateLimit({ windowMs: 60000, max: 30 }), async (req, res) => {
  const url = String(req.body?.url || "");
  if (!/^https?:\/\//i.test(url)) return res.status(400).json({ success: false, error: "url must start with http(s)://" });
  try {
    const out = await browseService.browse(url, { wantLinks: req.body?.links !== false, maxChars: 40000 });
    res.json({ success: true, ...out });
  } catch (error) {
    res.status(502).json({ success: false, error: "Could not read that page.", tried: error.tried || [] });
  }
});
app.use(createExplainRouter({ ask: (messages, options) => askGemini(messages, options), rateLimit, timeContext }));
app.use(createPhoneRouter({ ask: (messages, options) => askGemini(messages, options), rateLimit }));
// Assistant: orchestrator, model router, tasks/scheduler, memory, metrics (see docs/ASSISTANT.md)
const assistantRouter = createAssistantRouter({
  ask: (messages, options) => askGemini(messages, options),
  stream: (messages, options, onToken) => streamGemini(messages, options, onToken),
  rateLimit,
  // logged-in users: the older "remember that..." memories in Postgres are used too
  extraFacts: async uid => (databaseReady && uid.startsWith("u:")) ? (await memoryService.listMemories(pool, uid.slice(2), 50)).map(r => ({ text: r.fact, id: "pg" + r.id })) : []
});
app.use(assistantRouter);
let assistantPgTries = 0;
(function attachAssistantDb() {
  if (!process.env.DATABASE_URL || assistantPgTries++ > 30) return;
  if (!databaseReady || !pool) return setTimeout(attachAssistantDb, 5000).unref();
  assistantRouter.usePostgres(pool).then(() => console.log("Assistant state is stored in Postgres."), e => { console.error("Assistant Postgres attach failed:", e.message); });
})();

// ==================================================
// FRONTEND CAPABILITIES
// ==================================================
app.get("/api/capabilities", (req, res) => {
  res.json({
    success: true,
    app: "Rairolaxy AI",
    chat: {
      enabled: Boolean(
        GEMINI_API_KEY || NVIDIA_API_KEY
      ),
      endpoint: "/api/chat"
    },
    vision: {
      enabled: Boolean(GEMINI_API_KEY),
      endpoint: "/api/vision",
      cameraFrameAnalysis: Boolean(GEMINI_API_KEY),
      screenFrameAnalysis: Boolean(GEMINI_API_KEY),
      continuousLiveStream: false,
      supportedImageTypes: [
        "image/jpeg",
        "image/png",
        "image/webp"
      ]
    },
    database: {
      configured: Boolean(pool),
      ready: databaseReady
    },
    auth: {
      enabled: authService.isConfigured() && Boolean(pool),
      required: process.env.REQUIRE_AUTH === "true",
      signupEndpoint: "/api/auth/signup",
      loginEndpoint: "/api/auth/login",
      meEndpoint: "/api/auth/me"
    },
    voice: {
      enabled: voiceRoutes.isConfigured(),
      ttsEndpoint: "/api/voice/tts",
      sttEndpoint: "/api/voice/stt"
    },
    callMode: {
      enabled: liveService.isConfigured(),
      websocket: "/ws/call",
      input: { audio: "pcm16 16kHz mono", video: "jpeg frames (camera or screen)" },
      output: { audio: "pcm16 24kHz mono" },
      captions: true,
      interruption: true
    },
    chatFeatures: {
      streamingEndpoint: "/api/chat/stream",
      depthModes: ["quick", "normal", "deep"],
      followUpSuggestions: true,
      liveDataAndNews: true,
      adaptsToUser: ["child", "friendly", "coder", "expert"],
      memoryEndpoint: authService.isConfigured() && Boolean(pool) ? "/api/memory" : null,
      feedbackEndpoint: Boolean(pool) ? "/api/feedback" : null,
      conversationSearch: "/api/conversations?q=",
      saveByConversationId: Boolean(pool)
    },
    instantAnswers: { dateTimeAndMath: true, cache: true },
    officialPaperQA: { enabled: Boolean(GEMINI_API_KEY), note: "CBSE sample paper question N -> official PDF" },
    phoneAgent: { plan: "/api/phone/plan", step: "/api/phone/step", chatFlag: 'send {"device":"android"} to /api/chat to get phoneTask' },
    explain: { endpoint: "/api/explain", levels: ["child", "simple", "normal", "expert"], languageLessons: true },
    webSearchInChat: searxngService.isConfigured(),
    search: {
      enabled: searxngService.isConfigured(),
      endpoint: "/api/search"
    },
    crawl: {
      enabled: crawl4aiService.isConfigured(),
      endpoint: "/api/crawl"
    },
    researchAgent: {
      enabled: Boolean(process.env.AGENT_URL),
      endpoint: "/api/agent/research"
    },
    inception: {
      enabled: Boolean(INCEPTION_API_KEY),
      statusEndpoint: "/api/providers/inception/status",
      modelsEndpoint: "/api/providers/inception/models",
      chatEndpoint: "/api/providers/inception/chat",
      fimEndpoint: "/api/providers/inception/fim",
      editEndpoint: "/api/providers/inception/edit"
    }
  });
});

// ==================================================
// GEMINI MODEL DIAGNOSTICS
// GET /api/providers/gemini/models
// ==================================================
app.get("/api/providers/gemini/models", async (req, res) => {
  try {
    const models = await getAvailableGeminiModels(
      req.query.refresh === "true"
    );

    return res.json({
      success: true,
      provider: "Gemini",
      count: models.length,
      models
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: safeError(error)
    });
  }
});

// ==================================================
// MAIN CHAT API
// GEMINI -> NVIDIA FALLBACK
// ==================================================
// Prepares one chat turn: who is talking, whether live data is needed, and the prompt.
async function loadHistory(userId, conversationId, limit = 20) {
  if (!databaseReady || !userId || !/^[0-9a-fA-F-]{1,40}$/.test(String(conversationId || ""))) return [];

  const owned = await pool.query(
    `SELECT id FROM conversations WHERE id = $1 AND user_id = $2`,
    [conversationId, userId]
  );
  if (!owned.rows.length) return [];

  const r = await pool.query(
    `SELECT role, content FROM (
       SELECT role, content, id FROM messages
       WHERE conversation_id = $1 ORDER BY id DESC LIMIT $2
     ) t ORDER BY id ASC`,
    [conversationId, limit]
  );
  return r.rows.filter(m => ["user", "assistant"].includes(m.role));
}

// Saves one finished exchange into the conversation (only for logged-in owners).
async function persistTurn(turn, answer, provider) {
  if (!turn.conversationId || !turn.user || !databaseReady) return;

  try {
    const owned = await pool.query(
      `SELECT id, title FROM conversations WHERE id = $1 AND user_id = $2`,
      [turn.conversationId, turn.user.id]
    );
    if (!owned.rows.length) return;

    await pool.query(
      `INSERT INTO messages (conversation_id, role, content, provider)
       VALUES ($1, 'user', $2, NULL), ($1, 'assistant', $3, $4)`,
      [turn.conversationId, turn.userText.slice(0, 20000), answer.slice(0, 20000), provider]
    );

    const title = owned.rows[0].title;
    const newTitle =
      !title || title === "New Chat"
        ? turn.userText.replace(/\s+/g, " ").trim().slice(0, 60)
        : title;

    await pool.query(
      `UPDATE conversations SET updated_at = NOW(), title = $2 WHERE id = $1`,
      [turn.conversationId, newTitle]
    );
  } catch (error) {
    console.error("Could not save chat turn:", safeError(error));
  }
}

async function prepareTurn(body = {}, user = null) {
  // Logged-in users can send only conversationId: history comes from the database.
  let historyBody = body;
  if (
    user &&
    body.conversationId &&
    !(Array.isArray(body.messages) && body.messages.length)
  ) {
    try {
      const past = await loadHistory(user.id, body.conversationId);
      if (past.length) historyBody = { ...body, messages: past };
    } catch (error) {
      console.error("Could not load history:", safeError(error));
    }
  }

  let messages = normalizeMessages(historyBody);
  const last = messages[messages.length - 1];
  const userText = last.content;
  const persona = detectPersona(messages, body.profile);
  const depth = detectDepth(last.content, body.depth);
  // Device commands (call, message, play a song, open an app...) only when the app says it runs on a phone.
  const onPhone = body.device === "android" || body.device === "phone" || body.phone === true;
  const phone = onPhone ? phoneCommand.parse(userText) : null;
  const instant = body.instant === false ? null : tryInstant(userText, { timezone: body.timezone });

  // Memory: only for logged-in users, only what they asked to be remembered.
  let memories = [];
  let justRemembered = false;
  let memoryAction = null;

  if (user && pool && databaseReady) {
    try {
      const fact = memoryService.extractRemember(last.content);
      if (fact) {
        await memoryService.addMemory(pool, user.id, fact);
        justRemembered = true;
        memoryAction = "saved";
      } else if (memoryService.isForgetAll(last.content)) {
        await memoryService.clearMemories(pool, user.id);
        memoryAction = "cleared";
      }
      memories = (await memoryService.listMemories(pool, user.id, 20)).map(m => m.fact);
    } catch (error) {
      console.error("Memory skipped:", safeError(error));
    }
  }
  const wantFresh =
    body.webSearch === true ||
    (body.webSearch !== false &&
      (needsFresh(last.content) || wantsSearch(last.content)));

  // The user pasted a link: read the page itself (JS pages too) so the answer comes from it.
  const pasted = last.content.match(/https?:\/\/[^\s<>"')]+/i);
  let pastedSource = null;
  if (pasted && !docqa.detect(last.content)) {
    try {
      const page = await browseService.browse(pasted[0], { wantLinks: false, maxChars: 14000 });
      messages = [
        ...messages.slice(0, -1),
        { role: "user", content: last.content + `\n\n[PAGE CONTENT of ${page.url} (read just now via ${page.tier})]\n${page.text}\n[END PAGE CONTENT]` }
      ];
      pastedSource = { n: 1, title: page.url, url: page.url };
    } catch (error) {
      console.error("Link read failed:", safeError(error));
    }
  }

  // Hindu calendar questions (ekadashi, purnima, tithi...): dates computed on the server.
  const pg = buildPanchangContext(last.content, {
    location: body.location,
    timezone: body.timezone
  });
  if (pg) {
    messages = [
      ...messages.slice(0, -1),
      { role: "user", content: last.content + pg.block }
    ];
  }

  let live = "none";
  let sources = pastedSource ? [pastedSource] : [];
  let grounding = false;
  if (pastedSource) live = "web";

  // "Explain question N of this year's CBSE sample paper": use the official PDF itself.
  let docReq = null;
  try { docReq = docqa.detect(last.content, new Date()); } catch { docReq = null; }
  let docNote = null;
  if (docReq && GEMINI_API_KEY) {
    try {
      const searchFn = searxngService.isConfigured()
        ? async q => ((await searxngService.search(q, { limit: 8 }))?.results || []).map(r => ({ url: r.url, title: r.title }))
        : null;
      const paper = await docqa.findPaper(docReq, { searchFn });
      messages = [
        ...messages.slice(0, -1),
        {
          role: "user",
          content: last.content + "\n\n" + docqa.instructionFor(docReq),
          attachments: [{ mime: "application/pdf", data: paper.buf.toString("base64") }]
        }
      ];
      sources = [{ n: 1, title: "Official CBSE sample paper (PDF)", url: paper.url }];
      live = "web";
      docNote = paper.url;
    } catch (error) {
      console.error("Official paper lookup failed:", safeError(error));
      messages = [
        ...messages.slice(0, -1),
        {
          role: "user",
          content: last.content +
            "\n\n[SYSTEM NOTE: the official CBSE paper could not be downloaded just now. Do NOT guess the question text. Tell the student honestly you could not open the official PDF, and ask them to send a photo or the question text so you can explain it.]"
        }
      ];
    }
  }

  if (wantFresh && !docNote) {
    // Present-day sources: SearXNG (if set up) + dated Google News headlines, ranked by year fit.
    try {
      const news = isNews(last.content);
      const web = await buildWebContext(last.content.slice(0, 300), {
        now: new Date(),
        fresh: true,
        news: news ? true : undefined,
        categories: news && searxngService.isConfigured() ? "news" : undefined,
        timeRange: news ? "day" : undefined
      });

      if (web.block) {
        messages = [
          ...messages.slice(0, -1),
          { role: "user", content: last.content + web.block }
        ];
        sources = web.sources;
        live = "web";
      }
    } catch (error) {
      console.error("Web search skipped:", safeError(error));
    }

    // Without our own search engine, let Gemini also search Google for anything the headlines miss.
    if (
      GEMINI_API_KEY &&
      !searxngService.isConfigured() &&
      Date.now() > groundingBlockedUntil
    ) {
      grounding = true;
      if (live === "none") live = "grounded";
    }

    if (live === "none" && GEMINI_API_KEY && Date.now() > groundingBlockedUntil) {
      grounding = true;
      live = "grounded";
    }
  }

  // Default: Gemini may search the web by itself whenever it decides it needs to
  // (CHAT_GROUNDING=always|off, default always). The app can disable it per request.
  if (
    live === "none" &&
    GEMINI_API_KEY &&
    Date.now() > groundingBlockedUntil &&
    body.webSearch !== false &&
    (process.env.CHAT_GROUNDING || "always") === "always"
  ) {
    grounding = true;
    live = "available";
  }

  const promptFor = state =>
    buildSystemPrompt({
      base: SYSTEM_PROMPT,
      persona,
      timezone: body.timezone,
      live: state,
      needsFresh: wantFresh,
      depth,
      memories,
      justRemembered
    });

  // Quick questions go to the fastest model; hard or deep ones to the strongest.
  const hard = depth === "deep" || persona === "coder" || userText.length > 600;
  const tier = depth === "quick" ? "fast" : hard ? "smart" : "default";
  const cacheable =
    !user && !instant && !phone && !wantFresh && !grounding && !memories.length && !pg &&
    messages.length === 1 && !messages[0].attachments && !docReq;
  const cacheKey = cacheable
    ? answerCache.key([userText.trim().toLowerCase(), persona, depth, body.timezone || ""])
    : null;

  return {
    phone,
    instant,
    tier,
    cacheKey,
    messages,
    persona,
    wantFresh,
    live,
    sources,
    grounding,
    systemPrompt: promptFor(live),
    promptFor,
    timezone: body.timezone,
    depth,
    maxTokens: DEPTH_TOKENS[depth],
    userText,
    user,
    conversationId: body.conversationId || null,
    memoryAction
  };
}

// Gemini first, NVIDIA as fallback. Returns the raw text (suggestions not yet split).
async function answerOnce(turn) {
  if (turn.phone) {
    const p = turn.phone;
    const say = p.kind === "clarify" ? p.question : p.kind === "direct" ? p.say : "Theek hai, main phone par ye kaam shuru karta hoon.";
    return { raw: say, provider: "Phone", model: "command", fallbackUsed: false, sources: [], liveUsed: false };
  }
  if (turn.instant) {
    return { raw: turn.instant.answer, provider: "Instant", model: turn.instant.kind, fallbackUsed: false, sources: [], liveUsed: false };
  }
  if (turn.cacheKey) {
    const hit = answerCache.get(turn.cacheKey);
    if (hit) return { ...hit, cached: true };
  }
  const out = await answerFresh(turn);
  if (turn.cacheKey && !out.fallbackUsed) answerCache.set(turn.cacheKey, out);
  return out;
}

async function answerFresh(turn) {
  const providerErrors = [];

  if (GEMINI_API_KEY) {
    try {
      let result;

      try {
        result = await askGemini(turn.messages, {
          systemPrompt: turn.systemPrompt,
          grounding: turn.grounding,
          maxTokens: turn.maxTokens,
          tier: turn.tier
        });
      } catch (error) {
        if (!turn.grounding) throw error;

        // Google Search was rejected (quota, plan or model support): answer without it
        // rather than not answering at all.
        console.error("Grounded answer failed, retrying without search:", safeError(error));
        groundingBlockedUntil = Date.now() + 10 * 60 * 1000;
        turn.live = turn.live === "grounded" ? "none" : turn.live;
        turn.systemPrompt = turn.promptFor(turn.live === "web" ? "web" : "none");
        turn.grounding = false;
        result = await askGemini(turn.messages, {
          systemPrompt: turn.systemPrompt,
          grounding: false,
          maxTokens: turn.maxTokens
        });
      }

      return {
        raw: result.answer,
        provider: "Gemini",
        model: result.model,
        fallbackUsed: false,
        sources: result.sources.length ? result.sources : turn.sources,
        liveUsed:
          turn.live === "web" ||
          turn.live === "grounded" ||
          result.sources.length > 0
      };
    } catch (error) {
      const reason = safeError(error);
      providerErrors.push({ provider: "Gemini", error: reason });
      console.error("Gemini failover:", reason);
    }
  }

  if (NVIDIA_API_KEY) {
    try {
      // NVIDIA has no Google Search: only keep "live" if we attached web results.
      const live = turn.live === "web" ? "web" : "none";
      const raw = await askNvidia(turn.messages, turn.promptFor(live), turn.maxTokens);

      return {
        raw,
        provider: "NVIDIA",
        model: NVIDIA_MODEL,
        fallbackUsed: true,
        sources: turn.sources,
        liveUsed: live === "web"
      };
    } catch (error) {
      const reason = safeError(error);
      providerErrors.push({ provider: "NVIDIA", error: reason });
      console.error("NVIDIA fallback failed:", reason);
    }
  }

  if (INCEPTION_API_KEY) {
    try {
      const live = turn.live === "web" ? "web" : "none";
      const raw = await askInceptionChat(turn.messages, turn.promptFor(live), turn.maxTokens);
      return {
        raw,
        provider: "Inception",
        model: inceptionGood || "mercury",
        fallbackUsed: true,
        sources: turn.sources,
        liveUsed: live === "web"
      };
    } catch (error) {
      const reason = safeError(error);
      providerErrors.push({ provider: "Inception", error: reason });
      console.error("Inception fallback failed:", reason);
    }
  }

  const error = new Error("All configured AI providers failed.");
  error.providerErrors = providerErrors;
  throw error;
}

function nowInfo(timezone) {
  const t = timeContext(timezone);
  return { date: t.date, time: t.time, timezone: t.zone, iso: t.iso };
}

app.post("/api/chat", async (req, res) => {
  let turn;

  try {
    turn = await prepareTurn(req.body || {}, req.user || null);
  } catch (error) {
    return res.status(400).json({
      success: false,
      error: error.message
    });
  }

  try {
    const out = await answerOnce(turn);
    const { text, suggestions } = splitSuggestions(out.raw);
    const answer = text || out.raw.trim();
    await persistTurn(turn, answer, out.provider);

    return res.json({
      success: true,
      app: "Rairolaxy AI",
      reply: answer,
      response: answer,
      answer,
      identity: "Rairolaxy AI",
      provider: out.provider,
      model: out.model,
      fallbackUsed: out.fallbackUsed,
      persona: turn.persona,
      depth: turn.depth,
      memory: turn.memoryAction,
      liveData: out.liveUsed,
      suggestions,
      sources: out.sources,
      phoneTask: turn.phone || null,
      now: nowInfo(turn.timezone)
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: "All configured AI providers failed.",
      providerErrors: error.providerErrors || []
    });
  }
});

// ==================================================
// STREAMING CHAT (Server-Sent Events)
// POST /api/chat/stream  -> same body as /api/chat
// events: meta, token, done, error
// ==================================================
app.post("/api/chat/stream", async (req, res) => {
  let turn;

  try {
    turn = await prepareTurn(req.body || {}, req.user || null);
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const send = event => res.write(`data: ${JSON.stringify(event)}\n\n`);
  let aborted = false;
  req.on("close", () => { aborted = true; });

  send({ type: "meta", persona: turn.persona, depth: turn.depth, memory: turn.memoryAction, liveData: turn.live === "web" || turn.live === "grounded" });

  const filter = createMarkerFilter();
  let sentAny = false;

  try {
    if (turn.phone || turn.instant || (turn.cacheKey && answerCache.get(turn.cacheKey))) throw new Error("shortcut");
    if (!GEMINI_API_KEY) throw new Error("no gemini");

    const result = await streamGemini(
      turn.messages,
      { systemPrompt: turn.systemPrompt, grounding: turn.grounding, maxTokens: turn.maxTokens, tier: turn.tier },
      chunk => {
        if (aborted) return;
        const visible = filter.push(chunk);
        if (visible) {
          sentAny = true;
          send({ type: "token", text: visible });
        }
      }
    );

    const end = filter.end();
    if (end.rest) send({ type: "token", text: end.rest });
    await persistTurn(turn, end.text || "", "Gemini");

    send({
      type: "done",
      provider: "Gemini",
      model: result.model,
      suggestions: end.suggestions,
      sources: result.sources.length ? result.sources : turn.sources,
      now: nowInfo(turn.timezone)
    });
  } catch (error) {
    if (!sentAny) {
      // Streaming unavailable: fall back to a normal answer, sent as one piece.
      try {
        const out = await answerOnce(turn);
        const { text, suggestions } = splitSuggestions(out.raw);
        await persistTurn(turn, text || out.raw.trim(), out.provider);
        send({ type: "token", text: text || out.raw.trim() });
        send({
          type: "done",
          provider: out.provider,
          model: out.model,
          suggestions,
          sources: out.sources,
          phoneTask: turn.phone || null,
          now: nowInfo(turn.timezone)
        });
      } catch {
        send({ type: "error", error: "All configured AI providers failed." });
      }
    } else {
      send({ type: "error", error: "The connection was interrupted." });
    }
  }

  res.end();
});

// ==================================================
// CURRENT DATE / TIME  GET /api/now?tz=Asia/Kolkata
// ==================================================
// Shows which AI models this server will try first (use it to confirm the new code is deployed).
app.get("/api/models", async (req, res) => {
  try {
    const gemini = GEMINI_API_KEY ? await getAvailableGeminiModels() : [];
    res.json({
      success: true,
      version: require("./package.json").version,
      gemini: gemini.slice(0, 8),
      geminiLive: liveService.config().models,
      nvidiaFallback: NVIDIA_API_KEY ? NVIDIA_MODEL : null,
      chatGrounding: process.env.CHAT_GROUNDING || "always"
    });
  } catch (error) {
    res.status(502).json({ success: false, error: safeError(error) });
  }
});

app.get("/api/now", (req, res) => {
  res.json({ success: true, ...nowInfo(req.query.tz) });
});

// ==================================================
// CAMERA / SCREEN VISION API
// POST /api/vision
// ==================================================
app.post("/api/vision", async (req, res) => {
  const body = req.body || {};
  const source = body.source === "camera" ? "camera" : "screen";

  // One frame (image) or up to 4 frames (images, oldest first) from the app.
  const images = Array.isArray(body.images) && body.images.length
    ? body.images.slice(-4)
    : body.image
      ? [body.image]
      : [];

  if (!images.length) {
    return res.status(400).json({
      success: false,
      error: 'Send "image" (one frame) or "images" (up to 4 frames).'
    });
  }

  const question =
    typeof body.prompt === "string" && body.prompt.trim()
      ? body.prompt.trim()
      : typeof body.question === "string"
        ? body.question.trim()
        : "";

  try {
    const result = await askGeminiVision(images, question.slice(0, 2000), source);

    return res.json({
      success: true,
      app: "Rairolaxy AI",
      answer: result.answer,
      reply: result.answer,
      response: result.answer,
      provider: "Gemini",
      model: result.model,
      source,
      frames: images.length
    });
  } catch (error) {
    console.error("Vision error:", safeError(error));

    const bad = /Image|base64|JPEG|small|large/.test(error.message || "");

    return res.status(bad ? 400 : error.status || 502).json({
      success: false,
      error: bad ? error.message : safeError(error)
    });
  }
});

// ==================================================
// INCEPTION STATUS + MODELS
// ==================================================
app.get("/api/providers/inception/status", (req, res) => {
  res.json({
    success: true,
    configured: Boolean(INCEPTION_API_KEY),
    provider: "Inception",
    baseUrl: INCEPTION_URL
  });
});

app.get("/api/providers/inception/models", async (req, res) => {
  try {
    const [chat, fim, edit] = await Promise.allSettled([
      inceptionRequest("/chat/completions/models"),
      inceptionRequest("/fim/completions/models"),
      inceptionRequest("/edit/completions/models")
    ]);

    return res.json({
      success: true,
      chat: chat.status === "fulfilled"
        ? chat.value.data || []
        : [],
      fim: fim.status === "fulfilled"
        ? fim.value.data || []
        : [],
      edit: edit.status === "fulfilled"
        ? edit.value.data || []
        : [],
      errors: [chat, fim, edit]
        .filter(item => item.status === "rejected")
        .map(item => safeError(item.reason))
    });
  } catch (error) {
    return res.status(error.status || 502).json({
      success: false,
      error: safeError(error)
    });
  }
});

// ==================================================
// INCEPTION CHAT
// ==================================================
app.post("/api/providers/inception/chat", async (req, res) => {
  try {
    const data = await inceptionRequest(
      "/chat/completions",
      req.body,
      "POST"
    );

    return res.json({
      success: true,
      provider: "Inception",
      data
    });
  } catch (error) {
    return res.status(error.status || 502).json({
      success: false,
      error: safeError(error)
    });
  }
});

// ==================================================
// INCEPTION FIM
// ==================================================
app.post("/api/providers/inception/fim", async (req, res) => {
  try {
    const data = await inceptionRequest(
      "/fim/completions",
      req.body,
      "POST"
    );

    return res.json({
      success: true,
      provider: "Inception",
      data
    });
  } catch (error) {
    return res.status(error.status || 502).json({
      success: false,
      error: safeError(error)
    });
  }
});

// ==================================================
// INCEPTION EDIT
// ==================================================
app.post("/api/providers/inception/edit", async (req, res) => {
  try {
    const data = await inceptionRequest(
      "/edit/completions",
      req.body,
      "POST"
    );

    return res.json({
      success: true,
      provider: "Inception",
      data
    });
  } catch (error) {
    return res.status(error.status || 502).json({
      success: false,
      error: safeError(error)
    });
  }
});

// ==================================================
// DATABASE: CREATE CONVERSATION
// ==================================================
app.post("/api/conversations", async (req, res) => {
  if (!databaseReady) {
    return res.status(503).json({
      success: false,
      error: "Database is not ready."
    });
  }

  const userId = authService.resolveUserId(req, req.body?.userId);
  const title = String(
    req.body?.title || "New Chat"
  ).slice(0, 200);

  if (!userId) {
    return res.status(400).json({
      success: false,
      error: "userId is required."
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO conversations (user_id, title)
       VALUES ($1, $2) RETURNING *`,
      [userId, title]
    );

    return res.json({
      success: true,
      conversation: result.rows[0]
    });
  } catch (error) {
    console.error("Create conversation error:", safeError(error));

    return res.status(500).json({
      success: false,
      error: "Could not create conversation."
    });
  }
});

// ==================================================
// DATABASE: LIST CONVERSATIONS
// ==================================================
app.get("/api/conversations", async (req, res) => {
  if (!databaseReady) {
    return res.status(503).json({
      success: false,
      error: "Database is not ready."
    });
  }

  const userId = authService.resolveUserId(req, req.query.userId);

  if (!userId) {
    return res.status(400).json({
      success: false,
      error: "userId is required."
    });
  }

  try {
    const q = String(req.query.q || "").trim().slice(0, 100);
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);

    // q searches titles and message text (case-insensitive).
    const result = q
      ? await pool.query(
          `SELECT c.* FROM conversations c
           WHERE c.user_id = $1 AND (
             c.title ILIKE $2 OR EXISTS (
               SELECT 1 FROM messages m
               WHERE m.conversation_id = c.id AND m.content ILIKE $2))
           ORDER BY c.updated_at DESC LIMIT $3`,
          [userId, `%${q.replace(/[%_\\]/g, m => "\\" + m)}%`, limit]
        )
      : await pool.query(
          `SELECT * FROM conversations
           WHERE user_id = $1
           ORDER BY updated_at DESC LIMIT $2`,
          [userId, limit]
        );

    return res.json({
      success: true,
      conversations: result.rows
    });
  } catch (error) {
    console.error("List conversations error:", safeError(error));

    return res.status(500).json({
      success: false,
      error: "Could not load conversations."
    });
  }
});

// ==================================================
// DATABASE: SAVE MESSAGE
// ==================================================
app.post("/api/conversations/:id/messages", async (req, res) => {
  if (!databaseReady) {
    return res.status(503).json({
      success: false,
      error: "Database is not ready."
    });
  }

  const conversationId = req.params.id;
  if (!/^[0-9a-fA-F-]{1,40}$/.test(conversationId)) {
    return res.status(400).json({ success: false, error: "Bad conversation id." });
  }
  const userId = authService.resolveUserId(req, req.body?.userId);
  const role = req.body?.role;
  const content = String(req.body?.content || "").trim();
  const provider = req.body?.provider || null;

  if (!userId || !["user", "assistant"].includes(role) || !content) {
    return res.status(400).json({
      success: false,
      error: "userId, valid role and content are required."
    });
  }

  if (content.length > 20000) {
    return res.status(400).json({
      success: false,
      error: "Message is too long."
    });
  }

  try {
    const check = await pool.query(
      `SELECT id FROM conversations
       WHERE id = $1 AND user_id = $2`,
      [conversationId, userId]
    );

    if (!check.rows.length) {
      return res.status(404).json({
        success: false,
        error: "Conversation not found."
      });
    }

    const result = await pool.query(
      `INSERT INTO messages (conversation_id, role, content, provider)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [conversationId, role, content, provider]
    );

    await pool.query(
      `UPDATE conversations
       SET updated_at = NOW()
       WHERE id = $1`,
      [conversationId]
    );

    return res.json({
      success: true,
      message: result.rows[0]
    });
  } catch (error) {
    console.error("Save message error:", safeError(error));

    return res.status(500).json({
      success: false,
      error: "Could not save message."
    });
  }
});

// ==================================================
// DATABASE: GET CONVERSATION MESSAGES
// ==================================================
app.get("/api/conversations/:id/messages", async (req, res) => {
  if (!databaseReady) {
    return res.status(503).json({
      success: false,
      error: "Database is not ready."
    });
  }

  const userId = authService.resolveUserId(req, req.query.userId);

  if (!/^[0-9a-fA-F-]{1,40}$/.test(req.params.id)) {
    return res.status(400).json({ success: false, error: "Bad conversation id." });
  }

  if (!userId) {
    return res.status(400).json({
      success: false,
      error: "userId is required."
    });
  }

  try {
    const check = await pool.query(
      `SELECT id FROM conversations
       WHERE id = $1 AND user_id = $2`,
      [req.params.id, userId]
    );

    if (!check.rows.length) {
      return res.status(404).json({
        success: false,
        error: "Conversation not found."
      });
    }

    const result = await pool.query(
      `SELECT * FROM (
         SELECT * FROM messages WHERE conversation_id = $1
         ORDER BY id DESC LIMIT 500
       ) t ORDER BY id ASC`,
      [req.params.id]
    );

    return res.json({
      success: true,
      messages: result.rows
    });
  } catch (error) {
    console.error("Load messages error:", safeError(error));

    return res.status(500).json({
      success: false,
      error: "Could not load messages."
    });
  }
});

// ==================================================
// SERVER START
// ==================================================
app.use(security.notFound);
app.use(security.errorHandler);

async function startServer() {
  await initializeDatabase();

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `Rairolaxy AI backend running on port ${PORT}`
    );
    console.log("Primary AI: Gemini automatic model discovery");
    console.log("Fallback AI: NVIDIA");
    console.log("Vision API: /api/vision");
    console.log("Inception API: enabled when configured");
    console.log("Call mode: ws://<host>/ws/call");
  });

  // Longer than common proxy idle timeouts, so streams and keep-alive connections are not cut.
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;

  liveService.attachLiveServer(httpServer, { systemPrompt: SYSTEM_PROMPT });

  const shutdown = signal => {
    console.log(`${signal} received, shutting down.`);
    httpServer.close(() => {
      (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

process.on("unhandledRejection", reason => {
  console.error("Unhandled rejection:", safeError(reason));
});

startServer().catch(error => {
  console.error("Server startup error:", safeError(error));
  process.exit(1);
});
      
