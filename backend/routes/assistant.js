const express = require("express");
const { TaskStore } = require("../services/taskStore");
const { MemoryStore } = require("../services/memoryStore");
const { Metrics } = require("../services/metrics");
const { createOrchestrator } = require("../services/orchestrator");
const { capabilities } = require("../services/modelRouter");
const { DeviceStore } = require("../services/deviceStore");
const pgState = require("../services/pgState");

// deps: { ask(messages, opts)->{answer,model,sources}, stream(messages, opts, onToken)->{model,sources}, rateLimit, tasks?, memory?, metrics? }
function createAssistantRouter(deps) {
  const router = express.Router();
  const metrics = deps.metrics || new Metrics();
  const memory = deps.memory || new MemoryStore();
  const tasks = deps.tasks || new TaskStore();
  const devices = deps.devices || new DeviceStore();
  const orch = createOrchestrator({ ask: deps.ask, stream: deps.stream, memory, tasks, metrics, extraFacts: deps.extraFacts });
  // Optional Postgres mirror: call router.usePostgres(pool) once the database is ready.
  const usePostgres = async pool => { await pgState.attach(tasks, pool, "tasks"); await pgState.attach(memory, pool, "memory"); await pgState.attach(devices, pool, "devices"); };
  const lim = deps.rateLimit ? [deps.rateLimit({ windowMs: 60000, max: 90, name: "assistant" })] : [];

  // background jobs: research runs outside the conversation pipeline
  tasks.register("reminder", t => ({ message: t.payload.message || t.title }));
  tasks.register("phone_action", t => ({ action: t.payload.action }));
  tasks.register("research", async t => { const o = await deps.ask([{ role: "user", content: String(t.payload.query) }], { tier: "smart", grounding: true, maxTokens: 2500 }); return { answer: o.answer, sources: o.sources || [] }; });
  tasks.on((ev) => { metrics.inc("tasks." + ev); });
  if (deps.startWorker !== false) tasks.start();
  const sweeper = setInterval(() => memory.sweep(), 10 * 60000); sweeper.unref();

  // A user is the logged-in account, else a registered device that proves it with its secret. Never a guessable id.
  function who(req) {
    if (req.user && req.user.id) return "u:" + req.user.id;
    const id = String(req.headers["x-device-id"] || "").replace(/[^\w-]/g, "").slice(0, 64), secret = String(req.headers["x-device-secret"] || "");
    return id && devices.verify(id, secret) ? "d:" + id : null;
  }
  const needUser = (req, res, next) => { const u = who(req); if (!u) return res.status(401).json({ success: false, error: "login, or register this device first (POST /api/assistant/register) and send x-device-id + x-device-secret" }); req.uid = u; return next(); };
  const regLimit = deps.rateLimit ? [deps.rateLimit({ windowMs: 3600000, max: 20, name: "assistant-register" })] : [];
  router.post("/api/assistant/register", ...regLimit, (req, res) => { try { res.json(Object.assign({ success: true }, devices.register())); } catch (e) { res.status(503).json({ success: false, error: e.message }); } });

  router.get("/api/assistant/capabilities", (req, res) => res.json({ success: true, capabilities: capabilities() }));

  // POST /api/assistant  { text, sessionId?, tzOffsetMin?, voice?, confirmId?, confirm? }
  // Server-sent events when Accept: text/event-stream (tokens stream as they are generated), JSON otherwise.
  router.post("/api/assistant", ...lim, needUser, async (req, res) => {
    const b = req.body || {};
    const input = { userId: req.uid, sessionId: String(b.sessionId || "default").slice(0, 64), text: b.text, tzOffsetMin: b.tzOffsetMin, voice: b.voice, hasImage: b.hasImage, verify: b.verify, confirmId: b.confirmId, confirm: b.confirm === true };
    if (/text\/event-stream/.test(req.headers.accept || "")) {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
      let closed = false; req.on("close", () => { closed = true; });
      await orch.handle(input, ev => { if (!closed) res.write(`data: ${JSON.stringify(ev)}\n\n`); });
      return res.end();
    }
    const events = []; let text = "";
    const final = await orch.handle(input, ev => { events.push(ev); if (ev.type === "token") text += ev.text; });
    res.json({ success: true, text, events: events.filter(e => e.type !== "token"), result: final });
  });

  router.get("/api/assistant/tasks", ...lim, needUser, (req, res) => res.json({ success: true, tasks: tasks.list(req.uid), stats: tasks.stats() }));
  router.post("/api/assistant/tasks", ...lim, needUser, (req, res) => {
    const b = req.body || {};
    if (!["reminder", "research", "phone_action"].includes(b.kind)) return res.status(400).json({ success: false, error: "kind must be reminder, research or phone_action" });
    try { res.json({ success: true, task: tasks.add({ userId: req.uid, kind: b.kind, title: b.title || b.payload?.query || b.payload?.message || b.kind, payload: b.payload || {}, runAt: b.runAt, delayMs: b.delayMs, repeat: b.repeat || null }) }); }
    catch (e) { res.status(400).json({ success: false, error: e.message }); }
  });
  router.delete("/api/assistant/tasks/:id", ...lim, needUser, (req, res) => res.json({ success: tasks.cancel(req.params.id, req.uid) }));
  router.get("/api/assistant/due", ...lim, needUser, (req, res) => res.json({ success: true, due: tasks.due(req.uid) }));
  router.post("/api/assistant/due/:id/ack", ...lim, needUser, (req, res) => res.json({ success: tasks.ack(req.params.id, req.uid) }));

  router.get("/api/assistant/memory", ...lim, needUser, (req, res) => res.json({ success: true, facts: memory.list(req.uid) }));
  router.post("/api/assistant/memory", ...lim, needUser, (req, res) => { try { res.json({ success: true, fact: memory.add(req.uid, req.body?.text) }); } catch (e) { res.status(400).json({ success: false, error: e.message }); } });
  router.post("/api/assistant/memory/:id/approve", ...lim, needUser, (req, res) => { const f = memory.approve(req.uid, req.params.id); res.status(f ? 200 : 404).json({ success: !!f, fact: f }); });
  router.patch("/api/assistant/memory/:id", ...lim, needUser, (req, res) => { try { const f = memory.edit(req.uid, req.params.id, req.body?.text); res.status(f ? 200 : 404).json({ success: !!f, fact: f }); } catch (e) { res.status(400).json({ success: false, error: e.message }); } });
  router.delete("/api/assistant/memory/:id", ...lim, needUser, (req, res) => res.json({ success: memory.remove(req.uid, req.params.id) }));
  router.delete("/api/assistant/memory", ...lim, needUser, (req, res) => res.json({ success: true, removed: memory.clear(req.uid) }));

  router.post("/api/assistant/telemetry", ...lim, (req, res) => { metrics.clientReport(req.body || {}); res.json({ success: true }); });
  router.get("/api/assistant/metrics", (req, res) => {
    const tok = process.env.METRICS_TOKEN;
    if (!tok || req.headers.authorization !== "Bearer " + tok) return res.status(404).json({ success: false, error: "Not found" });
    res.json({ success: true, metrics: metrics.snapshot(), tasks: tasks.stats() });
  });
  router.usePostgres = usePostgres; router._parts = { tasks, memory, metrics, orch, devices };
  return router;
}
module.exports = { createAssistantRouter };
