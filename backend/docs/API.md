# Rairolaxy AI backend: API summary

Send `Authorization: Bearer <token>` (from `/api/auth/login`) when logged in.
With `REQUIRE_AUTH=true` everything below except `/health`, `/api/now`, `/api/capabilities`
and `/api/auth/*` needs the token.

## Chat
- `POST /api/chat` and `POST /api/chat/stream` (Server-Sent Events: `meta`, `token`, `done`, `error`)
  - body: `message` or `messages[]`, optional `conversationId` (logged-in users: history is loaded and the
    exchange is saved automatically; first message becomes the title), `timezone`,
    `depth` (`quick` | `normal` | `deep`, auto-detected from wording), `webSearch` (`true` force, `false` off),
    `profile: { mode: "child" | "coder" | "expert" | "friendly" }`
  - reply: `reply`, `suggestions[]` (3 follow-up questions), `sources[]`, `persona`, `depth`, `liveData`, `memory`, `now`
- Present-day search: the year is detected ("this year", 2026, "2026-27"), added to queries, results are ranked by year fit and older-year pages are marked OLD; dated Google News headlines are merged in.
- Live data (news, "today", scores, prices, future/forecast questions, "search karo"): SearXNG, else Gemini Google Search.
- `GET /api/now?tz=` current date/time. `GET /api/models` model order (check the deployed version).

## Memory (login required)
`GET/POST /api/memory`, `DELETE /api/memory/:id`, `DELETE /api/memory`. The AI also saves facts when the user says
"remember that ..." / "yaad rakhna ki ...", and clears them on "forget everything".

## Conversations
`POST/GET /api/conversations` (`?q=` searches titles and messages, `?limit=`), `PATCH/DELETE /api/conversations/:id`,
`GET/POST /api/conversations/:id/messages`.

## Other
`POST /api/vision` (`image` or `images[]` up to 4 frames oldest first, `source` camera|screen, `question`; data URL or plain base64, JPEG/PNG/WEBP), `POST /api/feedback` (`rating` 1 or -1),
`GET /api/search`, `POST /api/crawl`, `POST /api/agent/research`, `POST /api/voice/tts|stt`,
`wss://<host>/ws/call` (see CALL_MODE.md), `/api/providers/inception/*` (login + rate limited).

## Safety defaults
Security headers, CORS limited to `FRONTEND_URL` (comma separated), per-user/IP rate limits, JSON errors,
request IDs, no chat text in logs, graceful shutdown.


## Instant answers, official papers, phone agent, explainer
- Date/time/day and plain arithmetic are answered locally (`provider: "Instant"`), identical stateless questions are cached ~10 min.
- Model routing: `depth:"quick"` -> fastest (flash-lite first); deep/coder/long -> pro first; otherwise flash first.
- "CBSE class 10 maths basic sample paper question 3": server downloads the official PDF from cbseacademic.nic.in (current session, then previous), gives the PDF to Gemini, `sources` holds the PDF URL. If the PDF cannot be opened the AI says so instead of guessing.
- `POST /api/phone/plan`, `POST /api/phone/step`, `GET /api/phone/actions`; `/api/chat` with `"device":"android"` returns `phoneTask`. See `docs/PHONE_AGENT.md`.
- `POST /api/explain {question, level: child|simple|normal|expert, language: hindi|hinglish|english, image?}` -> `{title, summary, steps:[{say,write,highlight,pause}], quiz, verified}`. Arithmetic is re-checked on the server (`verified`, one automatic repair). "Hindi sikhao"-type questions switch to a slow letters/words lesson.

## Browser-style reading
`POST /api/browse {url, links?}` -> `{text, links:[{url,text}], tier}`. Tiers: your Crawl4AI (if `CRAWL4AI_URL`), Jina Reader (`BROWSE_JINA=false` to disable; it sends the URL to r.jina.ai), plain fetch. Links pasted in a chat message are read the same way. CBSE paper lookup also reads the board's listing pages and only accepts PDFs of the wanted session.
