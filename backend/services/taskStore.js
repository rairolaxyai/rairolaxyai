// Persistent task scheduler: one-time, delayed and recurring jobs, retries with backoff, status.
// Storage is a JSON file written atomically (DATA_DIR/tasks.json). NOTE: on hosts with an ephemeral disk
// (e.g. Render free) the file is lost on redeploy/restart-from-scratch: attach a persistent disk and set DATA_DIR.
const fs = require("fs"), path = require("path"), crypto = require("crypto");

class TaskStore {
  constructor({ file, now = () => Date.now(), maxTasksPerUser = 200 } = {}) {
    this.file = file || path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "tasks.json");
    this.now = now; this.maxTasksPerUser = maxTasksPerUser;
    this.tasks = new Map(); this.handlers = new Map(); this.timer = null; this.running = new Set(); this.listeners = [];
    this.load();
  }
  load() {
    try { for (const t of JSON.parse(fs.readFileSync(this.file, "utf8"))) { if (t.status === "running") t.status = "pending"; this.tasks.set(t.id, t); } } catch { /* first start */ }
  }
  snapshot() { return [...this.tasks.values()]; }
  restore(rows) { for (const t of rows) { if (t.status === "running") t.status = "pending"; this.tasks.set(t.id, t); } }
  save() {
    if (this.onSave) try { this.onSave(); } catch { /* mirror errors are logged by the adapter */ }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify([...this.tasks.values()]));
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error("task store save failed:", e.message); }
  }
  on(fn) { this.listeners.push(fn); }
  emit(ev, t) { for (const f of this.listeners) try { f(ev, t); } catch { /* listener errors never break the worker */ } }
  register(kind, handler) { this.handlers.set(kind, handler); }

  add({ userId, kind, title = "", payload = {}, runAt, delayMs, repeat = null, maxAttempts = 3 }) {
    if (!userId) throw new Error("userId required");
    if (!kind) throw new Error("kind required");
    const mine = [...this.tasks.values()].filter(t => t.userId === userId && ["pending", "running"].includes(t.status)).length;
    if (mine >= this.maxTasksPerUser) throw new Error("too many active tasks");
    const at = runAt != null ? Number(runAt) : this.now() + Math.max(0, Number(delayMs) || 0);
    if (!Number.isFinite(at)) throw new Error("bad time");
    if (repeat) {
      const ok = repeat.type === "interval" ? repeat.everyMs >= 60000 : ["daily", "weekly"].includes(repeat.type);
      if (!ok) throw new Error("bad repeat (interval needs everyMs >= 60000)");
    }
    const t = { id: crypto.randomUUID(), userId, kind, title: String(title).slice(0, 200), payload, runAt: at, repeat, status: "pending", attempts: 0, maxAttempts, runs: 0, lastError: null, result: null, createdAt: this.now(), updatedAt: this.now(), firedAt: null, ackedAt: null };
    this.tasks.set(t.id, t); this.save(); this.emit("added", t); return t;
  }
  get(id, userId) { const t = this.tasks.get(id); return t && (!userId || t.userId === userId) ? t : null; }
  list(userId, { status } = {}) { return [...this.tasks.values()].filter(t => t.userId === userId && (!status || t.status === status)).sort((a, b) => a.runAt - b.runAt); }
  cancel(id, userId) { const t = this.get(id, userId); if (!t || ["done", "cancelled"].includes(t.status) && !t.repeat) return false; t.status = "cancelled"; t.updatedAt = this.now(); this.save(); this.emit("cancelled", t); return true; }
  remove(id, userId) { const t = this.get(id, userId); if (!t) return false; this.tasks.delete(id); this.save(); return true; }
  // Fired reminders the app has not yet shown. The app polls this (no push service is configured).
  due(userId) { return [...this.tasks.values()].filter(t => t.userId === userId && t.firedAt && !t.ackedAt && (t.kind === "reminder" || t.kind === "phone_action")).sort((a, b) => a.firedAt - b.firedAt); }
  ack(id, userId) { const t = this.get(id, userId); if (!t) return false; t.ackedAt = this.now(); this.save(); return true; }

  nextRun(t, from) {
    const r = t.repeat; if (!r) return null;
    const step = r.type === "interval" ? r.everyMs : r.type === "daily" ? 86400000 : 7 * 86400000;
    let n = t.runAt + step; while (n <= from) n += step;           // missed runs are skipped, never replayed in a burst
    if (r.until && n > r.until) return null;
    return n;
  }
  async runOne(t) {
    const h = this.handlers.get(t.kind);
    t.status = "running"; t.attempts += 1; t.updatedAt = this.now(); this.running.add(t.id);
    try {
      if (!h) throw new Error("no handler for " + t.kind);
      let to; const guard = new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), t.payload && t.payload.timeoutMs || 60000); });
      let result; try { result = await Promise.race([Promise.resolve(h(t)), guard]); } finally { clearTimeout(to); }
      t.result = result === undefined ? null : result; t.lastError = null; t.runs += 1; t.firedAt = this.now(); t.ackedAt = null; t.attempts = 0;
      const n = this.nextRun(t, this.now());
      if (n) { t.runAt = n; t.status = "pending"; } else t.status = "done";
      this.emit("ok", t);
    } catch (e) {
      t.lastError = String(e.message || e).slice(0, 300);
      if (t.attempts >= t.maxAttempts) { t.status = "failed"; this.emit("failed", t); }
      else { t.status = "pending"; t.runAt = this.now() + Math.min(30 * 60000, 30000 * 2 ** (t.attempts - 1)); this.emit("retry", t); }
    } finally { t.updatedAt = this.now(); this.running.delete(t.id); this.save(); }
  }
  async tick() {
    const now = this.now(); const due = [...this.tasks.values()].filter(t => t.status === "pending" && t.runAt <= now && !this.running.has(t.id));
    await Promise.all(due.slice(0, 20).map(t => this.runOne(t)));   // independent jobs run in parallel
    return due.length;
  }
  start(everyMs = 5000) { if (this.timer) return; this.timer = setInterval(() => this.tick().catch(() => {}), everyMs); this.timer.unref(); this.tick().catch(() => {}); }
  stop() { clearInterval(this.timer); this.timer = null; }
  stats() { const s = { pending: 0, running: 0, done: 0, failed: 0, cancelled: 0 }; for (const t of this.tasks.values()) s[t.status] = (s[t.status] || 0) + 1; return s; }
}
module.exports = { TaskStore };
