# Call mode (real-time voice)

Backend: `services/live.js`, WebSocket at `/ws/call`. It bridges the app to the
Gemini Live API, so the Gemini key never reaches the app.

Needs: `GEMINI_API_KEY`, and `GEMINI_LIVE_MODEL` set to a Live-capable model
available to your key (check Google AI Studio; model names change).

## Connect

`wss://<server>/ws/call?token=<login token>`  (token needed when `REQUIRE_AUTH=true`)

## App -> server (JSON text frames)

| message | meaning |
|---|---|
| `{"type":"start","language":"hi-IN","voice":"Puck"}` | send first; opens the call |
| `{"type":"audio","data":"<base64 PCM16 16kHz mono>"}` | mic chunks (~20-100 ms each), stream continuously |
| `{"type":"video","data":"<base64 JPEG>"}` | camera or screen frame, max ~2 per second (extra are dropped) |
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
| `{"type":"error","error":"..."}` / `{"type":"closed"}` | show message, end call |

## Limits

One call per user (`CALL_MAX_PER_USER`), `CALL_MAX_MINUTES` per call (default 10),
2 MB per message.

## App-side work (not in this repo)

Mic capture at 16 kHz PCM16, streaming playback of 24 kHz PCM16 with the ability
to flush on `interrupted`, echo cancellation (use the platform voice-communication
audio mode), screen capture (MediaProjection on Android) and camera frames as JPEG
(~1 fps, ~768 px wide), mute/speaker/close buttons, and the captions view.
