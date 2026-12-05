// Real-time "call mode": a WebSocket bridge between the app and the Gemini Live API.
//
// App  <--ws-->  this server  <--ws-->  Gemini Live (BidiGenerateContent)
// The Gemini API key stays on the server. See docs/CALL_MODE.md for the protocol.
const WebSocket = require("ws");
const auth = require("./auth");
const { timeContext } = require("./persona");

const LIVE_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const MAX_SESSION_MS = Number(process.env.CALL_MAX_MINUTES || 10) * 60 * 1000;
const MAX_PER_USER = Number(process.env.CALL_MAX_PER_USER || 1);
const MAX_MSG_BYTES = 2 * 1024 * 1024; // one video frame / audio chunk
const MAX_FRAMES_PER_SEC = 2;

const active = new Map(); // key -> count

function config() {
  return {
    url: process.env.GEMINI_LIVE_URL || LIVE_URL,
    model: process.env.GEMINI_LIVE_MODEL || "models/gemini-live-2.5-flash-preview",
    voice: process.env.GEMINI_LIVE_VOICE || "Puck",
    apiKey: process.env.GEMINI_API_KEY || "",
  };
}

function isConfigured() {
  return Boolean(config().apiKey);
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function buildSetup(start, systemPrompt) {
  const { model, voice } = config();
  const language = typeof start.language === "string" ? start.language.slice(0, 12) : "";
  const speech = {
    voiceConfig: { prebuiltVoiceConfig: { voiceName: String(start.voice || voice).slice(0, 40) } },
  };
  if (language) speech.languageCode = language;

  const t = timeContext(start.timezone);
  const tools = process.env.CALL_GOOGLE_SEARCH === "true" ? [{ google_search: {} }] : undefined;

  return {
    setup: {
      model,
      ...(tools ? { tools } : {}),
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: speech,
      },
      systemInstruction: {
        parts: [
          {
            text:
              systemPrompt +
              `\n\nCURRENT DATE AND TIME: ${t.date}, ${t.time} (${t.zone}).` +
              "\n\nYou are in a live voice call. Reply in short, natural spoken sentences, " +
              "in the language the user speaks. No markdown, lists or emojis. " +
              "If the user shares their screen or camera, describe only what you can actually see.",
          },
        ],
      },
      // Live captions for both sides, like the call UI in the reference video.
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    },
  };
}

function attachLiveServer(httpServer, { systemPrompt = "You are Rairolaxy AI." } = {}) {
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
    if ((active.get(key) || 0) >= MAX_PER_USER) {
      send(client, { type: "error", error: "A call is already active." });
      return client.close(4429);
    }
    active.set(key, (active.get(key) || 0) + 1);

    let upstream = null;
    let ready = false;
    let closed = false;
    let lastFrame = 0;
    const timer = setTimeout(() => {
      send(client, { type: "error", error: "Call time limit reached." });
      end();
    }, MAX_SESSION_MS);

    function end() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      active.set(key, Math.max(0, (active.get(key) || 1) - 1));
      try { upstream?.close(); } catch {}
      try { client.close(); } catch {}
    }

    function openUpstream(start) {
      upstream = new WebSocket(`${cfg.url}?key=${encodeURIComponent(cfg.apiKey)}`);
      upstream.on("open", () => upstream.send(JSON.stringify(buildSetup(start, systemPrompt))));

      upstream.on("message", (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }

        if (msg.setupComplete) {
          ready = true;
          return send(client, { type: "ready" });
        }
        const sc = msg.serverContent;
        if (sc) {
          for (const part of sc.modelTurn?.parts || []) {
            if (part.inlineData?.data) {
              send(client, { type: "audio", data: part.inlineData.data, sampleRate: 24000 });
            }
          }
          if (sc.inputTranscription?.text) {
            send(client, { type: "caption", role: "user", text: sc.inputTranscription.text });
          }
          if (sc.outputTranscription?.text) {
            send(client, { type: "caption", role: "ai", text: sc.outputTranscription.text });
          }
          // User spoke over the AI: app must stop playing queued audio immediately.
          if (sc.interrupted) send(client, { type: "interrupted" });
          if (sc.turnComplete) send(client, { type: "turn_complete" });
        }
        if (msg.goAway) send(client, { type: "error", error: "Call is ending soon." });
      });

      upstream.on("error", (e) => {
        console.error("Live upstream error:", e.message);
        send(client, { type: "error", error: "Voice service connection failed." });
        end();
      });
      upstream.on("close", () => {
        send(client, { type: "closed" });
        end();
      });
    }

    client.on("message", (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }

      if (m.type === "start") {
        if (!upstream) openUpstream(m);
        return;
      }
      if (m.type === "end") return end();
      if (!ready || !upstream || upstream.readyState !== WebSocket.OPEN) return;

      if (m.type === "audio" && typeof m.data === "string") {
        // 16-bit PCM, 16 kHz, mono, base64
        upstream.send(JSON.stringify({ realtimeInput: { audio: { data: m.data, mimeType: "audio/pcm;rate=16000" } } }));
      } else if (m.type === "video" && typeof m.data === "string") {
        const now = Date.now();
        if (now - lastFrame < 1000 / MAX_FRAMES_PER_SEC) return; // drop extra frames
        lastFrame = now;
        upstream.send(JSON.stringify({ realtimeInput: { video: { data: m.data, mimeType: "image/jpeg" } } }));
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

module.exports = { attachLiveServer, isConfigured, buildSetup };
