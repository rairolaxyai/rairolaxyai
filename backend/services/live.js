// Real-time "call mode": a WebSocket bridge between the app and the Gemini Live API.
//
// App  <--ws-->  this server  <--ws-->  Gemini Live (BidiGenerateContent)
// The Gemini API key stays on the server. See docs/CALL_MODE.md for the protocol.
//
// What makes calls robust:
//  - model fallback chain (first model that accepts the setup wins)
//  - context-window compression, so screen/camera calls are not cut at 2 minutes
//  - session resumption: when Google closes the connection (~10 min) we reconnect
//    with the saved handle and the app never notices
//  - Google Search tool for live facts, full-phone-screen aware prompt
// "ws" is loaded lazily: if the host has not installed it yet, only call mode is off and
// the rest of the server (chat!) still starts.
let WebSocket = null;
function loadWs() {
  if (WebSocket) return true;
  try {
    WebSocket = require("ws");
    return true;
  } catch {
    return false;
  }
}
const crypto = require("crypto");
const auth = require("./auth");
const { normalizeFrame } = require("./frames");
const { timeContext } = require("./persona");

const LIVE_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const MAX_SESSION_MS = Number(process.env.CALL_MAX_MINUTES || 240) * 60 * 1000;
const MAX_PER_USER = Number(process.env.CALL_MAX_PER_USER || 1);
const MAX_MSG_BYTES = 3 * 1024 * 1024; // one video frame / audio chunk
const MAX_FRAMES_PER_SEC = 2;
const STATIC_RESEND_MS = 4000; // an unchanged screen is re-sent at most this often
const MAX_RECONNECTS = 12;          // in a row, without a stable stretch between them
const STABLE_MS = 60 * 1000;        // a connection that lived this long resets the counter
const HEARTBEAT_MS = Number(process.env.CALL_HEARTBEAT_MS || 20000);     // ping both sides so proxies / sleeping phones do not silently drop the call
const STALL_MS = Number(process.env.CALL_STALL_MS || 15000);         // user spoke but the model produced nothing for this long -> restart upstream

const active = new Map(); // key -> end() of the running call

function config() {
  const first = process.env.GEMINI_LIVE_MODEL || "models/gemini-3.8-live";
  const extra = (process.env.GEMINI_LIVE_FALLBACK_MODELS ||
    "models/gemini-3.1-flash-live-preview,models/gemini-2.5-flash-native-audio-preview-12-2025")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  const norm = (m) => (m.startsWith("models/") ? m : `models/${m}`);
  return {
    url: process.env.GEMINI_LIVE_URL || LIVE_URL,
    models: [...new Set([first, ...extra].map(norm))],
    voice: process.env.GEMINI_LIVE_VOICE || "Puck",
    apiKey: process.env.GEMINI_API_KEY || "",
    search: process.env.CALL_GOOGLE_SEARCH !== "false",
  };
}

function isConfigured() {
  return Boolean(config().apiKey) && loadWs();
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

const CALL_RULES =
  "You are in a live voice call, like a friend on the phone.\n" +
  "- Speak in short, natural sentences, in the language the user speaks. No markdown, lists, emojis or reading out symbols.\n" +
  "- Answer first, then stop. Let the user talk. Ask at most one short question at a time.\n" +
  "- If the user interrupts, drop what you were saying and answer the new thing.\n" +
  "- You can search the web: do it for news, scores, prices, weather, 'today' or 'latest' questions and anything you are unsure about, " +
  "and say the facts plainly, mentioning how fresh they are.\n" +
  "- SCREEN SHARING: when screen frames arrive they show the user's WHOLE phone screen, not one particular app. " +
  "The user can switch between any apps, the home screen or settings at any time. Always trust the newest frame, " +
  "name the app you recognise from its interface, read on-screen text, and guide step by step (what to tap and where). " +
  "Never claim to see the screen unless frames are arriving; never touch or control anything yourself.\n" +
  "- CAMERA: camera frames show the user's surroundings; describe only what is actually visible.\n" +
  "- Never read out passwords, OTPs, card numbers or other private details you can see; tell the user to cover them.";

function buildSetup(start, systemPrompt, model, { handle, tools = true } = {}) {
  const cfg = config();
  const language = typeof start.language === "string" ? start.language.slice(0, 12) : "";
  const speech = {
    voiceConfig: { prebuiltVoiceConfig: { voiceName: String(start.voice || cfg.voice).slice(0, 40) } },
  };
  if (language) speech.languageCode = language;

  const t = timeContext(start.timezone);

  const setup = {
    model,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: speech,
    },
    systemInstruction: {
      parts: [
        {
          text:
            systemPrompt +
            `\n\nCURRENT DATE AND TIME: ${t.date}, ${t.time} (${t.zone}).\n\n` +
            CALL_RULES,
        },
      ],
    },
    // Live captions for both sides, like the call UI in the reference video.
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // No hard session cut-off: old turns are summarised away as the call grows.
    contextWindowCompression: { slidingWindow: {} },
    // Lets us reconnect to the same conversation when Google closes the socket.
    sessionResumption: handle ? { handle } : {},
  };
  if (tools && cfg.search) setup.tools = [{ google_search: {} }];
  return { setup };
}

function attachLiveServer(httpServer, { systemPrompt = "You are Rairolaxy AI." } = {}) {
  if (!loadWs()) {
    console.error('Call mode disabled: the "ws" package is not installed (run npm install).');
    return null;
  }
  const wss = new WebSocket.Server({ server: httpServer, path: "/ws/call", maxPayload: MAX_MSG_BYTES });

  wss.on("connection", (client, req) => {
    const cfg = config();
    if (!cfg.apiKey) {
      send(client, { type: "error", error: "Call mode is not configured on the server." });
      return client.close(1011);
    }

    // Auth: ?token=<jwt>. Required when REQUIRE_AUTH=true.
    let user = null;
    try {
      const token = new URL(req.url, "http://x").searchParams.get("token");
      if (token) user = auth.verifyToken(token);
    } catch {}
    if (process.env.REQUIRE_AUTH === "true" && !user) {
      send(client, { type: "error", error: "Login required." });
      return client.close(4401);
    }

    const key = user?.id || req.socket.remoteAddress || "anon";
    // A new call from the same user replaces the old one (a phone that lost network leaves a ghost call behind).
    const previous = active.get(key);
    if (previous) { try { previous(); } catch {} }

    let upstream = null;
    let startMsg = null;
    let ready = false;
    let closed = false;
    // Screen / camera frame bookkeeping
    const lastFrameAt = { screen: 0, camera: 0 };
    const lastFrameHash = { screen: "", camera: "" };
    const stats = { accepted: 0, duplicates: 0, dropped: 0, rejected: 0, lastError: "", source: "" };
    let statsSent = "";
    const statsTimer = setInterval(() => {
      const snapshot = JSON.stringify(stats);
      if (snapshot !== statsSent && stats.accepted + stats.duplicates + stats.dropped + stats.rejected > 0) {
        statsSent = snapshot;
        send(client, { type: "video_status", ...stats });
      }
    }, 3000);
    let handle = null; // session resumption handle
    let reconnects = 0;
    let wasReady = false; // has this call ever been live?

    // attempts: every model with tools, then the first model without tools.
    const attempts = [
      ...cfg.models.map((m) => ({ model: m, tools: true })),
      { model: cfg.models[0], tools: false },
    ];
    let attempt = 0;

    active.set(key, () => end());
    const timer = setTimeout(() => {
      send(client, { type: "error", error: "Call time limit reached." });
      end();
    }, MAX_SESSION_MS);

    // ---- keep-alive + stall watchdog (long calls) ----
    let clientAlive = true;
    let pendingSince = 0;  // user spoke, model has not answered yet
    let connectedAt = 0;
    client.on("pong", () => { clientAlive = true; });
    const heartbeat = setInterval(() => {
      if (!clientAlive) { console.error("Call client unresponsive, closing"); return end(); }
      clientAlive = false;
      try { client.ping(); } catch {}
      try { if (upstream && upstream.readyState === WebSocket.OPEN) upstream.ping(); } catch {}
      if (pendingSince && ready && Date.now() - pendingSince > STALL_MS && handle) {
        pendingSince = 0;
        console.error("Live model stalled, resuming session");
        send(client, { type: "reconnecting", reason: "stalled" });
        try { upstream.close(); } catch {}
      }
    }, HEARTBEAT_MS);

    function end() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      clearInterval(statsTimer);
      clearInterval(heartbeat);
      if (active.get(key) === end) active.delete(key);
      try { upstream?.close(); } catch {}
      try { client.close(); } catch {}
    }

    function connect() {
      ready = false;
      const a = attempts[Math.min(attempt, attempts.length - 1)];
      const ws = new WebSocket(`${cfg.url}?key=${encodeURIComponent(cfg.apiKey)}`);
      upstream = ws;

      ws.on("open", () =>
        ws.send(JSON.stringify(buildSetup(startMsg, systemPrompt, a.model, { handle, tools: a.tools })))
      );

      ws.on("message", (raw) => {
        if (ws !== upstream) return;
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }

        if (msg.setupComplete) {
          ready = true;
          connectedAt = Date.now();
          pendingSince = 0;
          if (!wasReady) send(client, { type: "ready", model: a.model });
          else send(client, { type: "reconnected" });
          wasReady = true;
          return;
        }
        if (msg.sessionResumptionUpdate?.newHandle && msg.sessionResumptionUpdate.resumable !== false) {
          handle = msg.sessionResumptionUpdate.newHandle;
        }
        const sc = msg.serverContent;
        if (sc) {
          if (sc.modelTurn || sc.outputTranscription || sc.turnComplete) pendingSince = 0;
          for (const part of sc.modelTurn?.parts || []) {
            if (part.inlineData?.data) {
              send(client, { type: "audio", data: part.inlineData.data, sampleRate: 24000 });
            }
          }
          if (sc.inputTranscription?.text) {
            if (!pendingSince) pendingSince = Date.now();
            send(client, { type: "caption", role: "user", text: sc.inputTranscription.text });
          }
          if (sc.outputTranscription?.text) {
            send(client, { type: "caption", role: "ai", text: sc.outputTranscription.text });
          }
          // User spoke over the AI: app must stop playing queued audio immediately.
          if (sc.interrupted) send(client, { type: "interrupted" });
          if (sc.turnComplete) send(client, { type: "turn_complete" });
        }
        // goAway: Google is about to close the connection. Resume now with the newest handle,
        // before the close, so the call carries on with a short gap instead of dying.
        if (msg.goAway && handle && !closed) {
          send(client, { type: "reconnecting", reason: "server_goaway" });
          try { ws.close(); } catch {}
        }
      });

      ws.on("error", (e) => console.error("Live upstream error:", e.message));

      ws.on("close", () => {
        if (ws !== upstream || closed) return;

        // Never became live in this attempt: try the next model / config.
        if (!ready && !wasReady && attempt < attempts.length - 1) {
          attempt += 1;
          console.error(`Live setup failed, trying ${attempts[attempt].model}`);
          return connect();
        }
        // Dropped mid-call: resume the same conversation.
        if (wasReady && handle) {
          // Connections that stayed up for a while do not count against the limit.
          if (connectedAt && Date.now() - connectedAt > STABLE_MS) reconnects = 0;
          if (reconnects < MAX_RECONNECTS) {
            reconnects += 1;
            send(client, { type: "reconnecting", reason: "resume" });
            const wait = Math.min(3000, 200 * 2 ** (reconnects - 1));
            return void setTimeout(() => { if (!closed) connect(); }, wait);
          }
        }
        send(client, { type: "closed" });
        end();
      });
    }

    client.on("message", (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }

      if (m.type === "start") {
        if (!startMsg) {
          startMsg = m;
          connect();
        }
        return;
      }
      if (m.type === "end") return end();
      if (!ready || !upstream || upstream.readyState !== WebSocket.OPEN) return;

      if (m.type === "audio" && typeof m.data === "string") {
        // 16-bit PCM, 16 kHz, mono, base64
        upstream.send(JSON.stringify({ realtimeInput: { audio: { data: m.data, mimeType: "audio/pcm;rate=16000" } } }));
      } else if (m.type === "video" && typeof m.data === "string") {
        // source: "screen" (whole phone screen, any app) or "camera".
        const src = m.source === "camera" ? "camera" : "screen";
        stats.source = src;
        let frame;
        try {
          // Accepts data URLs and plain base64; JPEG, PNG or WEBP (checked from the file itself).
          frame = normalizeFrame(m.data);
        } catch (e) {
          stats.rejected += 1;
          stats.lastError = e.message;
          return;
        }
        const now = Date.now();
        if (now - lastFrameAt[src] < 1000 / MAX_FRAMES_PER_SEC) {
          stats.dropped += 1; // faster than the allowed frame rate
          return;
        }
        // An unchanged screen adds nothing: skip it, but refresh every few seconds.
        const hash = crypto.createHash("sha1").update(frame.base64).digest("hex");
        if (hash === lastFrameHash[src] && now - lastFrameAt[src] < STATIC_RESEND_MS) {
          stats.duplicates += 1;
          return;
        }
        lastFrameAt[src] = now;
        lastFrameHash[src] = hash;
        stats.accepted += 1;
        upstream.send(JSON.stringify({ realtimeInput: { video: { data: frame.base64, mimeType: frame.mimeType } } }));
      } else if (m.type === "text" && typeof m.text === "string") {
        upstream.send(JSON.stringify({ realtimeInput: { text: m.text.slice(0, 4000) } }));
      } else if (m.type === "audio_end") {
        // Mic muted/paused: flush so the model does not wait on a hanging turn.
        upstream.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      }
    });

    client.on("close", end);
    client.on("error", end);
  });

  return wss;
}

module.exports = { attachLiveServer, isConfigured, buildSetup, config };
