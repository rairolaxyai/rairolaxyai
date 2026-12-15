const test = require("node:test"), assert = require("node:assert");
const fs = require("fs"), os = require("os"), path = require("path"), Module = require("module");
const { TaskStore } = require("../services/taskStore");
const { MemoryStore } = require("../services/memoryStore");
const { Metrics } = require("../services/metrics");
const { createOrchestrator } = require("../services/orchestrator");
const { route, capabilities } = require("../services/modelRouter");
const tmp = n => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rx-")), n);
const ENV = { GEMINI_API_KEY: "k" };

// ---------- model router ----------
test("router: simple -> fast, hard -> smart, fresh facts -> grounding, unsupported modalities are honest", () => {
  assert.equal(route({ text: "hi" }, ENV).tier, "fast");
  assert.equal(route({ text: "prove that sqrt 2 is irrational, explain step by step in detail" }, ENV).tier, "smart");
  assert.equal(route({ text: "aaj ka IPL score kya hai" }, ENV).grounding, true);
  assert.equal(route({ text: "ek image bana do billi ki" }, ENV).unsupported, "image_generation");
  assert.equal(route({ text: "ek image bana do billi ki" }, { GEMINI_API_KEY: "k", IMAGE_MODEL: "m" }).unsupported, null);
  assert.equal(route({ text: "hello", voice: true }, ENV).maxTokens <= 400, true);
  assert.equal(route({ text: "what is this", hasImage: true }, ENV).modality, "vision");
  assert.equal(capabilities({}).audioGeneration, false);
});

// ---------- task store ----------
test("tasks: delayed job runs, persists, survives restart", async () => {
  const file = tmp("t.json"); let clock = 1000;
  const a = new TaskStore({ file, now: () => clock }); a.register("reminder", t => ({ message: t.title }));
  const t = a.add({ userId: "u", kind: "reminder", title: "chai", delayMs: 5000 });
  assert.equal(await a.tick(), 0); clock = 7000; assert.equal(await a.tick(), 1);
  assert.equal(a.get(t.id).status, "done"); assert.equal(a.due("u").length, 1);
  const b = new TaskStore({ file, now: () => clock }); assert.equal(b.get(t.id).status, "done");   // reloaded from disk
  assert.equal(b.ack(t.id, "u"), true); assert.equal(b.due("u").length, 0);
  assert.equal(b.get(t.id, "other"), null);                                                         // other users cannot see it
});
test("tasks: retries with backoff then fails; recurring reschedules and skips missed runs", async () => {
  let clock = 0; const s = new TaskStore({ file: tmp("t.json"), now: () => clock }); let calls = 0;
  s.register("flaky", () => { calls++; throw new Error("boom"); });
  const t = s.add({ userId: "u", kind: "flaky", runAt: 0, maxAttempts: 3 });
  await s.tick(); assert.equal(t.status, "pending"); assert.equal(t.runAt, 30000);
  clock = 30000; await s.tick(); assert.equal(t.runAt, 30000 + 60000);
  clock = 90000; await s.tick(); assert.equal(t.status, "failed"); assert.equal(calls, 3); assert.match(t.lastError, /boom/);
  s.register("ok", () => "x"); const r = s.add({ userId: "u", kind: "ok", runAt: 0, repeat: { type: "interval", everyMs: 60000 } });
  clock = 10 * 60000 + 5; await s.tick(); assert.equal(r.status, "pending"); assert.equal(r.runAt, 11 * 60000);   // no burst of 10 replays
  assert.throws(() => s.add({ userId: "u", kind: "ok", repeat: { type: "interval", everyMs: 1000 } }), /bad repeat/);
});
test("tasks: handler timeout and cancel", async () => {
  let clock = 0; const s = new TaskStore({ file: tmp("t.json"), now: () => clock });
  s.register("slow", () => new Promise(() => {}));
  const t = s.add({ userId: "u", kind: "slow", runAt: 0, maxAttempts: 1, payload: { timeoutMs: 20 } });
  await s.tick(); assert.equal(t.status, "failed"); assert.match(t.lastError, /timeout/);
  const c = s.add({ userId: "u", kind: "slow", delayMs: 999999 }); assert.equal(s.cancel(c.id, "u"), true); assert.equal(c.status, "cancelled");
});

// ---------- memory ----------
test("memory: explicit + proposed facts, approval, retrieval, edit, delete, secrets refused", () => {
  const m = new MemoryStore({ file: tmp("m.json") });
  const a = m.add("u", "mujhe chai bina cheeni ke pasand hai"); assert.equal(a.status, "approved");
  const p = m.propose("u", "mera naam Rohit hai"); assert.equal(p.status, "pending");
  assert.equal(m.retrieve("u", "naam batao").length, 0);                 // pending facts are never used
  m.approve("u", p.id); assert.equal(m.retrieve("u", "mera naam kya hai")[0].id, p.id);
  assert.equal(m.retrieve("u", "chai kaisi pasand hai")[0].id, a.id);
  assert.equal(m.edit("u", a.id, "mujhe coffee pasand hai").text, "mujhe coffee pasand hai");
  assert.throws(() => m.add("u", "mera password 1234 hai"), /secrets/);
  assert.equal(m.edit("other", a.id, "hack"), null); assert.equal(m.remove("other", a.id), false);
  assert.equal(m.remove("u", a.id), true); assert.equal(m.clear("u"), 1);
  const m2 = new MemoryStore({ file: m.file }); assert.equal(m2.list("u").length, 0);     // deletion persisted
});
test("memory: session window is bounded", () => {
  const m = new MemoryStore({ file: tmp("m.json"), sessionTurns: 3 });
  for (let i = 0; i < 20; i++) m.addTurn("u", "s", "user", "m" + i);
  assert.equal(m.history("u", "s").length, 6);
});

// ---------- orchestrator ----------
function rig(over = {}) {
  let clock = Date.UTC(2026, 11, 15, 4, 0, 0);
  const calls = [];
  const ask = async (messages, opts) => { calls.push({ messages, opts }); return { answer: over.answer || "जवाब", model: "m1", sources: [] }; };
  const stream = over.noStream ? null : async (messages, opts, on) => { calls.push({ messages, opts, streamed: true }); for (const c of ["ज", "वाब"]) on(c); return { model: "m-stream", sources: [] }; };
  const memory = new MemoryStore({ file: tmp("m.json"), now: () => clock }), tasks = new TaskStore({ file: tmp("t.json"), now: () => clock }), metrics = new Metrics();
  const o = createOrchestrator({ ask, stream, memory, tasks, metrics, env: ENV, now: () => clock });
  const run = async (text, extra = {}) => { const ev = []; const r = await o.handle(Object.assign({ userId: "u", sessionId: "s", text }, extra), e => ev.push(e)); return { ev, r, text: ev.filter(e => e.type === "token").map(e => e.text).join("") }; };
  return { run, calls, memory, tasks, metrics, tick: ms => { clock += ms; }, o };
}
test("orchestrator: answers stream token by token and record ttft", async () => {
  const { run, calls, metrics } = rig(); const out = await run("bharat ki rajdhani kya hai");
  assert.deepEqual(out.ev.filter(e => e.type === "token").map(e => e.text), ["ज", "वाब"]);
  assert.equal(out.r.kind, "answer"); assert.equal(out.r.model, "m-stream"); assert.equal(calls[0].opts.tier, "fast");
  assert.ok(metrics.snapshot().latencyMs.ttft.n >= 1);
});
test("orchestrator: stream failure before the first token falls back to ask()", async () => {
  const rg = rig(); const ask = async () => ({ answer: "fallback ok", model: "m2" });
  const o = createOrchestrator({ ask, stream: async () => { throw new Error("stream down"); }, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, env: ENV });
  const ev = []; await o.handle({ userId: "u", text: "namaste dost kaise ho" }, e => ev.push(e));
  assert.equal(ev.filter(e => e.type === "token").map(e => e.text).join(""), "fallback ok");
});
test("orchestrator: calculator tool, no model call", async () => {
  const { run, calls } = rig(); const out = await run("20% of 500"); assert.match(out.text, /= 100/); assert.equal(calls.length, 0);
  assert.equal((await run("12 x 12")).text.endsWith("144"), true);
});
test("orchestrator: sensitive actions need confirmation; decline and expiry work; confirmed action is released once", async () => {
  const { run, tick } = rig();
  const a = await run("mummy ko whatsapp pe good morning bhejo"); const c = a.ev.find(e => e.type === "confirm");
  assert.ok(c); assert.equal(c.action.action, "wa_contact"); assert.equal(a.ev.some(e => e.type === "action"), false);
  const y = await run("", { confirmId: c.id, confirm: true }); assert.equal(y.ev.find(e => e.type === "action").action.args.name, "mummy");
  assert.equal((await run("", { confirmId: c.id, confirm: true })).r.kind, "confirm_expired");     // cannot be replayed
  const b = await run("papa ko call karo"); const cb = b.ev.find(e => e.type === "confirm");
  assert.equal((await run("", { confirmId: cb.id, confirm: false })).r.kind, "cancelled");
  const d = await run("didi ko call karo"); const cd = d.ev.find(e => e.type === "confirm"); tick(6 * 60000);
  assert.equal((await run("", { confirmId: cd.id, confirm: true })).r.kind, "confirm_expired");
});
test("orchestrator: harmless actions run directly; OTP/password requests are refused; emergency is confirmed", async () => {
  const { run } = rig();
  assert.equal((await run("youtube pe kesariya chalao")).ev.find(e => e.type === "action").action.action, "yt_play");
  assert.equal((await run("7 baje ka alarm laga do")).ev.find(e => e.type === "action").action.args.hour, 7);
  assert.equal((await run("mummy ko otp bhej do")).r.kind, "refused");
  const e = await run("police ko call karo"); assert.ok(e.ev.find(x => x.type === "confirm"));
});
test("orchestrator: scheduled message becomes a persistent task only after confirmation", async () => {
  const { run, tasks } = rig();
  const a = await run("kal subah 7 baje mummy ko whatsapp pe good morning bhejna"); const c = a.ev.find(e => e.type === "confirm");
  assert.ok(c && c.schedule); assert.equal(tasks.list("u").length, 0);
  const y = await run("", { confirmId: c.id, confirm: true }); assert.equal(y.r.kind, "scheduled");
  const t = tasks.list("u")[0]; assert.equal(t.kind, "phone_action"); assert.equal(t.payload.action.args.name, "mummy");
  assert.equal(new Date(t.runAt).toISOString(), "2026-12-16T01:30:00.000Z");            // 07:00 IST
});
test("orchestrator: reminders (once, daily, interval), listing and cancelling", async () => {
  const { run, tasks, tick } = rig();
  const r1 = await run("10 minute baad yaad dilana ki chai peeni hai"); assert.equal(r1.r.kind, "reminder");
  const t1 = tasks.list("u")[0]; assert.equal(t1.title, "chai peeni hai"); assert.equal(t1.runAt - Date.UTC(2026, 11, 15, 4), 600000);
  await run("roz subah 7 baje yaad dilana dawai leni hai"); assert.equal(tasks.list("u").find(t => t.repeat).repeat.type, "daily");
  await run("har 2 ghante yaad dilana paani peena"); assert.equal(tasks.list("u").find(t => t.repeat && t.repeat.type === "interval").repeat.everyMs, 7200000);
  assert.equal((await run("yaad dilana chai")).r.kind, "need_time");
  assert.equal((await run("mere reminders dikhao")).r.n, 3);
  assert.equal((await run("sab reminders cancel karo")).r.n, 3); assert.equal(tasks.list("u", { status: "pending" }).length, 0);
});
test("orchestrator: remember / forget, memory is used in later answers, inferred facts only proposed", async () => {
  const { run, calls, memory } = rig();
  assert.equal((await run("yaad rakhna ki mujhe chai bina cheeni ke pasand hai")).r.kind, "memory_saved");
  await run("mere liye chai ka kya order karun aaj shaam ke liye"); assert.match(calls.at(-1).messages.at(-1).content, /bina cheeni/);
  const p = await run("mera naam Rohit hai, tum kaun ho bhai"); assert.ok(p.ev.find(e => e.type === "memory_proposal")); assert.equal(memory.list("u", "pending").length, 1);
  assert.equal((await run("forget everything")).r.kind, "memory_cleared"); assert.equal(memory.list("u").length, 0);
});
test("orchestrator: conversation context is passed on the next turn", async () => {
  const { run, calls } = rig(); await run("Delhi ke baare me batao thoda"); await run("aur uski aabadi?");
  const m = calls.at(-1).messages; assert.ok(m.some(x => x.content === "Delhi ke baare me batao thoda")); assert.equal(m.at(-1).content, "aur uski aabadi?");
});
test("orchestrator: verification pass corrects a wrong draft (smart tier only)", async () => {
  const rg = rig(); let n = 0;
  const ask = async (m) => ({ answer: ++n === 1 ? "draft with a mistake, long enough to be verified properly here" : "corrected answer", model: "m" });
  const o = createOrchestrator({ ask, stream: null, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, env: ENV });
  const ev = []; await o.handle({ userId: "u", text: "prove the theorem and derive the algorithm architecture step by step in detail", verify: true }, e => ev.push(e));
  assert.equal(ev.find(e => e.type === "correction").text, "corrected answer");
});
test("orchestrator: errors are reported, counted, and never crash", async () => {
  const rg = rig(); const o = createOrchestrator({ ask: async () => { throw new Error("all providers failed"); }, stream: null, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, env: ENV });
  const ev = []; const r = await o.handle({ userId: "u", text: "namaste kaise ho dost" }, e => ev.push(e));
  assert.equal(r.kind, "error"); assert.ok(ev.find(e => e.type === "error")); assert.equal(rg.metrics.snapshot().counters.errors, 1);
});
test("orchestrator: unsupported modality says so instead of faking", async () => {
  const { run, calls } = rig(); const o = await run("ek video bana do shaadi ki"); assert.match(o.text, /चालू नहीं/); assert.equal(calls.length, 0);
});

// ---------- HTTP layer (express replaced by a tiny recorder, so handlers are called exactly as Express would) ----------
test("routes: users are isolated, SSE and JSON both work, metrics need a token", async () => {
  const routes = {};
  const orig = Module._load;
  Module._load = function (req, ...a) { if (req === "express") return { Router: () => { const r = {}; for (const m of ["get", "post", "patch", "delete"]) r[m] = (p, ...h) => { routes[m.toUpperCase() + " " + p] = h; }; return r; } }; return orig.call(this, req, ...a); };
  delete require.cache[require.resolve("../routes/assistant")];
  const { createAssistantRouter } = require("../routes/assistant"); Module._load = orig;
  const rg = rig(); const { DeviceStore } = require("../services/deviceStore"); const router = createAssistantRouter({ ask: async () => ({ answer: "hello there", model: "x" }), stream: null, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, devices: new DeviceStore({ file: tmp("d.json") }), startWorker: false });
  const call = async (key, req) => { let status = 200, body, written = ""; const res = { status(s) { status = s; return this; }, json(b) { body = b; return this; }, writeHead() {}, write(s) { written += s; }, end() {} };
    const h = routes[key]; let i = 0; const rq = Object.assign({ headers: {}, body: {}, params: {}, on() {} }, req); const next = async () => { const f = h[i++]; if (!f) return; await f(rq, res, next); }; await next(); return { status, body, written }; };
  assert.equal((await call("POST /api/assistant", { body: { text: "hi" } })).status, 401);                       // no identity
  const ra = (await call("POST /api/assistant/register", {})).body, rb = (await call("POST /api/assistant/register", {})).body;
  assert.equal((await call("POST /api/assistant", { headers: { "x-device-id": ra.deviceId, "x-device-secret": "wrong" }, body: { text: "hi" } })).status, 401);   // guessed/stolen id is useless
  assert.equal((await call("POST /api/assistant", { headers: { "x-device-id": ra.deviceId }, body: { text: "hi" } })).status, 401);
  const A = { headers: { "x-device-id": ra.deviceId, "x-device-secret": ra.secret } }, B = { headers: { "x-device-id": rb.deviceId, "x-device-secret": rb.secret } };
  const j = await call("POST /api/assistant", Object.assign({ body: { text: "hello dost kaise ho" } }, A)); assert.equal(j.body.text, "hello there");
  const sse = await call("POST /api/assistant", { headers: { "x-device-id": ra.deviceId, "x-device-secret": ra.secret, accept: "text/event-stream" }, body: { text: "hello dost kaise ho" } });
  assert.match(sse.written, /"type":"token"/); assert.match(sse.written, /"type":"done"/);
  await call("POST /api/assistant/memory", Object.assign({ body: { text: "mujhe chai pasand hai" } }, A));
  assert.equal((await call("GET /api/assistant/memory", A)).body.facts.length, 1); assert.equal((await call("GET /api/assistant/memory", B)).body.facts.length, 0);
  assert.equal((await call("POST /api/assistant/tasks", Object.assign({ body: { kind: "shell", payload: {} } }, A))).status, 400);   // arbitrary kinds refused
  const t = await call("POST /api/assistant/tasks", Object.assign({ body: { kind: "reminder", title: "x", delayMs: 1000 } }, A)); assert.equal(t.body.success, true);
  assert.equal((await call("GET /api/assistant/tasks", B)).body.tasks.length, 0);
  assert.equal((await call("GET /api/assistant/metrics", {})).status, 404);
  process.env.METRICS_TOKEN = "tok"; assert.equal((await call("GET /api/assistant/metrics", { headers: { authorization: "Bearer tok" } })).body.success, true); delete process.env.METRICS_TOKEN;
});

// ---------- Postgres persistence (fake pool that behaves like a one-table database) ----------
function fakePool() { const rows = new Map(); return { rows, async query(sql, p) { if (/^CREATE/.test(sql)) return { rows: [] }; if (/^SELECT/.test(sql)) return { rows: rows.has(p[0]) ? [{ data: rows.get(p[0]) }] : [] }; if (/^INSERT/.test(sql)) { rows.set(p[0], JSON.parse(p[1])); return { rows: [] }; } throw new Error("unexpected sql " + sql); } }; }
test("postgres mirror: tasks, memory and devices survive losing the local disk", async () => {
  const pg = require("../services/pgState"), { DeviceStore } = require("../services/deviceStore"), pool = fakePool();
  const t1 = new TaskStore({ file: tmp("a.json") }), m1 = new MemoryStore({ file: tmp("a.json") }), d1 = new DeviceStore({ file: tmp("a.json") });
  await pg.attach(t1, pool, "tasks"); await pg.attach(m1, pool, "memory"); await pg.attach(d1, pool, "devices");
  const task = t1.add({ userId: "u", kind: "reminder", title: "x", delayMs: 60000 }); m1.add("u", "mujhe chai pasand hai"); const dev = d1.register();
  await new Promise(r => setTimeout(r, 20));
  // new server, brand-new empty disk, same database
  const t2 = new TaskStore({ file: tmp("b.json") }), m2 = new MemoryStore({ file: tmp("b.json") }), d2 = new DeviceStore({ file: tmp("b.json") });
  await pg.attach(t2, pool, "tasks"); await pg.attach(m2, pool, "memory"); await pg.attach(d2, pool, "devices");
  assert.equal(t2.get(task.id).title, "x"); assert.equal(m2.list("u").length, 1); assert.equal(d2.verify(dev.deviceId, dev.secret), true); assert.equal(d2.verify(dev.deviceId, "nope"), false);
});
test("orchestrator: old Postgres memories (extraFacts) are used in answers", async () => {
  const rg = rig(); const seen = [];
  const o = createOrchestrator({ ask: async m => { seen.push(m.at(-1).content); return { answer: "ok", model: "m" }; }, stream: null, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, env: ENV, extraFacts: async () => [{ text: "meri beti ka naam Aarohi hai" }] });
  await o.handle({ userId: "u:1", text: "meri beti ka naam kya hai batao" }, () => {});
  assert.match(seen[0], /Aarohi/);
});
test("load: 300 concurrent requests through the orchestrator finish fast and cleanly", async () => {
  const rg = rig(); const o = createOrchestrator({ ask: async () => { await new Promise(r => setTimeout(r, 5)); return { answer: "ok", model: "m" }; }, stream: null, memory: rg.memory, tasks: rg.tasks, metrics: rg.metrics, env: ENV });
  const t0 = Date.now(); const res = await Promise.all(Array.from({ length: 300 }, (_, i) => o.handle({ userId: "u" + (i % 30), sessionId: "s" + i, text: i % 3 ? "namaste dost kaise ho aaj" : "12*(3+4)" }, () => {})));
  assert.equal(res.filter(r => r.kind === "error").length, 0); assert.ok(Date.now() - t0 < 3000, "took " + (Date.now() - t0));
  const lat = rg.metrics.snapshot().latencyMs.total; console.log("# load 300 req: total ms", Date.now() - t0, "p95", lat.p95);
});

test("explain route: identical question is answered from cache, not regenerated", async () => {
  let handler; const orig = Module._load;
  Module._load = function (req, ...a) { if (req === "express") return { Router: () => ({ post: (p, ...h) => { handler = h[h.length - 1]; } }) }; if (req.endsWith("services/explainer")) return { explain: async () => { calls++; return { title: "t", steps: [] }; } }; return orig.call(this, req, ...a); };
  let calls = 0; delete require.cache[require.resolve("../routes/explain")];
  const { createExplainRouter } = require("../routes/explain"); Module._load = orig;
  createExplainRouter({ ask: async () => ({}), rateLimit: null, timeContext: () => ({ date: "d" }) });
  const mk = () => { let body; return { res: { json: b => { body = b; }, status() { return this; } }, get: () => body }; };
  const a = mk(); await handler({ body: { question: "Newton ka doosra niyam" } }, a.res); const b = mk(); await handler({ body: { question: "newton ka doosra niyam " } }, b.res);
  assert.equal(calls, 1); assert.equal(b.get().cached, true);
});
