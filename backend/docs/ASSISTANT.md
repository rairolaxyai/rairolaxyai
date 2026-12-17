# Assistant backend (orchestrator, router, scheduler, memory, metrics)

All endpoints are under `/api/assistant`. Identity = logged-in user, else a stable `x-device-id` header (8+ chars) sent by the app.

| Endpoint | What it does |
|---|---|
| `POST /api/assistant` `{text, sessionId, tzOffsetMin, voice, verify, confirmId, confirm}` | The orchestrator. `Accept: text/event-stream` streams events (`meta, token, tool, action, confirm, task, memory, memory_proposal, correction, done, error`); otherwise JSON. |
| `GET /api/assistant/capabilities` | What this server can really do (image/video generation only if `IMAGE_MODEL` / `VIDEO_MODEL` are set; audio generation: no). |
| `GET/POST/DELETE /api/assistant/tasks` | Persistent task list. kinds: `reminder`, `phone_action`, `research` (a background grounded web-research job). |
| `GET /api/assistant/due`, `POST /due/:id/ack` | Fired reminders / phone actions the app has not shown yet (the app polls; there is no push service). |
| `GET/POST/PATCH/DELETE /api/assistant/memory`, `POST /memory/:id/approve` | Long-term memory: list, add, approve a proposed fact, edit, delete, clear. |
| `POST /api/assistant/telemetry` | App reports interruptions / battery %-per-hour. |
| `GET /api/assistant/metrics` | Counters + p50/p95 latency (ttft, total), task stats. Needs `Authorization: Bearer $METRICS_TOKEN`; 404 when unset. |

## Pipeline (services/orchestrator.js)
1. Confirmation reply (`confirmId`) -> releases the stored action once (5 min expiry, no replay).
2. Memory commands ("yaad rakhna ...", "forget everything").
3. Task commands (list / cancel all) and reminders (once, daily, weekly, every N min/hours; Hindi/Hinglish times via `schedule.js`).
4. Phone intents via `shared/intent.js` (typos, Hinglish/Devanagari, filler words). Calls/messages/SMS/emergency/scheduled actions **require confirmation**; OTP/password/PIN are refused; harmless actions (open app, YouTube, browse, alarm, timer) are returned as `action` events for the app to execute.
5. Calculator tool (safe evaluator, cross-checked).
6. Model answer: `modelRouter` picks tier (fast/default/smart), live-search grounding and token budget; session history + approved memories are added; tokens stream; optional second-pass verification for smart answers (`verify:true` or `ASSISTANT_VERIFY=1`).
Fallback models, cooldowns and the Gemini -> NVIDIA -> Inception chain already live in `server.js`.

## Identity
Anonymous devices call `POST /api/assistant/register` once and keep `deviceId` + `secret` (only a hash is stored). Every call sends `x-device-id` and `x-device-secret`; a guessed id is rejected (401). Logged-in users use their token.

## State
With `DATABASE_URL` set, tasks, memory and devices are mirrored to Postgres (table `rx_state`) and reloaded at start, so redeploys no longer reset them. Without it they use files (below). Old pg "remember that..." memories are also used when answering for logged-in users.

## State files
`DATA_DIR/tasks.json`, `DATA_DIR/memory.json` (default `backend/data/`). On Render **free** the disk is wiped on redeploy: attach a persistent disk and set `DATA_DIR`, or the tasks/memory reset.

## Not built (needs things that are not in this repo / cannot be faked)
- Wake word ("Rairolaxy", "Rairolaxy suno"): must run on the phone with a wake-word model (e.g. Porcupine access key or a trained openWakeWord/Vosk model). Not a backend feature.
- Push notifications for reminders when the app is closed: needs Firebase (FCM) credentials. Today the app polls `/due` while it runs; Android alarms on the phone remain the reliable path.
- Redis: the single-instance in-memory cache/rate-limiter is used. Redis only matters with several server instances.
- Sarvam/ Gemini audio "full duplex" is provided by the existing `/live` Gemini Live bridge (`services/live.js`, see `docs/CALL_MODE.md`); its interruption/session-resume behaviour has not been tested end to end here.

## Understanding commands in any language
`POST /api/phone/understand` first runs the local rule reader (`shared/intent.js`: Hindi/Hinglish/English, instant, no model).
If it does not recognise the sentence, the model is called with the 8 most similar labelled examples
(`services/fewshot.js`, character 3-gram TF-IDF over `data/intent_corpus.jsonl` + `data/multilingual_seed.json`, works for every script).
`node scripts/eval-multilingual.js` measures 160 hand-written commands in 20 languages (rules only: ~21%; run with `--llm` and a key for the model path).
Seed translations were written by Claude and are not native-speaker verified.

## Credits

The phone planner in `backend/services/phoneLines.js` (several steps per model call, one command per line, `#N` element addressing, lenient parser, safety gate between planner and executor) adapts ideas and the command grammar of [Freefall](https://github.com/walidboulanouar/freefall) (MIT, © Freefall contributors). Freefall itself is a macOS/PC mouse-and-keyboard agent and does not run on Android; no Freefall code is shipped, only the design, re-written for Accessibility on the phone. The step-by-step JSON loop (`phoneAgent.js`) follows Open-AutoGLM / Mobilerun (DroidRun).

## Hands-free voice session (`POST /api/phone/command`)

`{ session, text }` -> `act` (native steps, e.g. dial a number), `agent` (a goal for the screen agent, e.g. skip the ad), `intent`, `confirm` or `chat`. Context is kept in memory for 30 minutes per session id (lost on a Render restart). The wake word and the microphone stay on the phone; a PC needs its own small agent that connects to the backend (not part of this change).
