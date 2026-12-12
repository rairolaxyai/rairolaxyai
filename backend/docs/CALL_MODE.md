# Call mode (real-time voice)

Backend: `services/live.js`, WebSocket at `/ws/call`. It bridges the app to the
Gemini Live API, so the Gemini key never reaches the app.

Needs: `GEMINI_API_KEY`. The server tries `GEMINI_LIVE_MODEL`, then each model in
`GEMINI_LIVE_FALLBACK_MODELS`, then the first model without web search, and uses the
first one that accepts the call (the `ready` message says which). Model names change:
check Google AI Studio and update the env values.

Built in: context-window compression (screen/camera calls are not cut after 2 minutes),
session resumption (the server silently reconnects when Google closes the socket and
sends `{"type":"reconnected"}`), live captions, interruption, Google Search for live
facts, current date/time, and a "whole phone screen, any app" screen-sharing prompt.

## Connect

`wss://<server>/ws/call?token=<login token>`  (token needed when `REQUIRE_AUTH=true`)

## App -> server (JSON text frames)

| message | meaning |
|---|---|
| `{"type":"start","language":"hi-IN","voice":"Puck","timezone":"Asia/Kolkata"}` | send first; opens the call |
| `{"type":"audio","data":"<base64 PCM16 16kHz mono>"}` | mic chunks (~20-100 ms each), stream continuously |
| `{"type":"video","data":"<base64 JPEG>","source":"screen"}` | whole-screen or camera frame (`"camera"`), max ~2 per second (extra are dropped). Use ~1024 px wide, quality ~70 so small text stays readable |
| `{"type":"text","text":"..."}` | typed message during the call |
| `{"type":"audio_end"}` | mic muted |
| `{"type":"end"}` | hang up |

## Server -> app

| message | what the app does |
|---|---|
| `{"type":"ready"}` | call is live, start streaming mic |
| `{"type":"audio","data":"<base64 PCM16 24kHz mono>"}` | queue and play |
| `{"type":"caption","role":"user"\|"ai","text":"..."}` | append to live captions |
| `{"type":"interrupted"}` | user talked over the AI: **stop and clear playback now** |
| `{"type":"turn_complete"}` | AI finished its reply |
| `{"type":"reconnected"}` | connection was renewed; keep going (no action) |
| `{"type":"error","error":"..."}` / `{"type":"closed"}` | show message, end call |

## Screen / camera frames

Send `{"type":"video","source":"screen","data":"..."}`. `data` may be a data URL
(`data:image/jpeg;base64,...`) or plain base64, JPEG, PNG or WEBP; the server checks the real file
type itself. Unchanged screens are skipped (re-sent every ~4 s), and at most 2 frames per second are
used. Every ~3 seconds the server sends `{"type":"video_status","accepted":N,"duplicates":N,"dropped":N,
"rejected":N,"lastError":"..."}` so the app can tell whether its frames are arriving; if `rejected`
grows, `lastError` says why.

## Limits

One call per user (`CALL_MAX_PER_USER`), `CALL_MAX_MINUTES` per call (default 240 = 4 hours),
3 MB per message.

## App-side work (not in this repo)

Mic capture at 16 kHz PCM16, streaming playback of 24 kHz PCM16 with the ability
to flush on `interrupted`, echo cancellation (use the platform voice-communication
audio mode), screen capture (MediaProjection on Android) and camera frames as JPEG
(~1 fps, ~768 px wide), mute/speaker/close buttons, and the captions view.

## Seeing the whole screen (all apps) on Android

Capture the **entire display**, not one app, and keep the call alive while the user
switches apps:

- Android 14+: start capture with
  `projectionManager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())`.
  This forces "entire screen" instead of letting the user pick a single app.
- Run the call in a **foreground service** (types `microphone` and `mediaProjection`) so the
  mic, the socket and the capture keep working while other apps are on screen.
- Send a frame about once a second (JPEG, ~1024 px wide). Pause frames when the screen is off.
- Show a clear "sharing screen" indicator and a stop button; the user must always know.

## Long calls (2-4 hours)
- `CALL_MAX_MINUTES` defaults to 240. Set it in your server env (an old `.env` with 30 will still cut calls at 30 minutes).
- Google closes the upstream socket about every 10 minutes: on `goAway` (and on any drop) the bridge reconnects with the session-resumption handle; the app gets `{"type":"reconnecting"}` then `{"type":"reconnected"}`. Keep the mic running, do not restart the call.
- Both sides are pinged every 20 s; a dead phone connection is dropped and a new call from the same user replaces the ghost call.
- Stall watchdog: if the user spoke and the model stays silent for 15 s, the upstream session is resumed automatically.
