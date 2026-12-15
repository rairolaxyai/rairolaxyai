// Memory engine: (1) session memory = rolling conversation window, (2) long-term memory = facts/preferences.
// Long-term memory is never written silently: either the user said "remember ..." (explicit) or the engine PROPOSES
// a fact and it stays "pending" until the user approves it. Everything can be listed, edited and deleted.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const STOP = new Set("the a an is are to of in on for and or my me i you it ko ka ki ke se me mai main hai hain tha aur ya yeh ye wo woh kya".split(" "));
const toks = s => String(s || "").toLowerCase().normalize("NFKC").split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1 && !STOP.has(w));
const PREF = /\b(?:mujhe|mera|meri|i)\s+(?:(?:\w+\s+){0,2})(?:pasand|like|love|prefer|hate|allergic|vegetarian|vegan)\b[^.!?\n]{0,120}|(?:मुझे|मेरा|मेरी)\s[^.!?\n]{2,120}(?:पसंद|पसन्द|एलर्जी|शाकाहारी)[^.!?\n]{0,60}|\bmy name is\s+\p{L}+|\bmera naam\s+\p{L}+(?:\s+hai)?|\bmain\s+\p{L}+\s+mein\s+rehta\s+hoon\b|\bi live in\s+\p{L}+/iu;

class MemoryStore {
  constructor({ file, now = () => Date.now(), maxFacts = 200, sessionTurns = 12 } = {}) {
    this.file = file || path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "memory.json");
    this.now = now; this.maxFacts = maxFacts; this.sessionTurns = sessionTurns;
    this.facts = new Map(); this.sessions = new Map(); this.load();
  }
  load() { try { for (const f of JSON.parse(fs.readFileSync(this.file, "utf8"))) this.facts.set(f.id, f); } catch { /* none yet */ } }
  snapshot() { return [...this.facts.values()]; }
  restore(rows) { for (const t of rows) { if (t.status === "running") t.status = "pending"; this.facts.set(t.id, t); } }
  save() {
    if (this.onSave) try { this.onSave(); } catch { /* mirror errors are logged by the adapter */ } try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = this.file + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, JSON.stringify([...this.facts.values()])); fs.renameSync(tmp, this.file); } catch (e) { console.error("memory save failed:", e.message); } }

  // ---- session memory (RAM only, expires) ----
  session(userId, sid) { const k = userId + ":" + (sid || "default"); let s = this.sessions.get(k); if (!s) { s = { turns: [], touched: this.now(), pending: null }; this.sessions.set(k, s); } s.touched = this.now(); return s; }
  addTurn(userId, sid, role, content) { const s = this.session(userId, sid); s.turns.push({ role, content: String(content).slice(0, 4000) }); while (s.turns.length > this.sessionTurns * 2) s.turns.shift(); }
  history(userId, sid) { return this.session(userId, sid).turns.slice(); }
  sweep(maxIdleMs = 2 * 3600000) { for (const [k, s] of this.sessions) if (this.now() - s.touched > maxIdleMs) this.sessions.delete(k); }
  clearSession(userId, sid) { this.sessions.delete(userId + ":" + (sid || "default")); }

  // ---- long-term memory ----
  add(userId, text, { status = "approved", source = "user" } = {}) {
    if (!userId) throw new Error("userId required");
    const fact = String(text || "").trim().replace(/\s+/g, " ").slice(0, 300); if (fact.length < 3) throw new Error("too short");
    if (/\b(otp|password|pin|cvv|passcode|पासवर्ड|ओटीपी|aadhaar|aadhar|card number)\b/i.test(fact)) throw new Error("secrets are never stored");
    const dup = [...this.facts.values()].find(f => f.userId === userId && f.text.toLowerCase() === fact.toLowerCase());
    if (dup) { if (status === "approved" && dup.status === "pending") { dup.status = "approved"; dup.updatedAt = this.now(); this.save(); } return dup; }
    const mine = [...this.facts.values()].filter(f => f.userId === userId);
    if (mine.length >= this.maxFacts) throw new Error("memory full: delete something first");
    const f = { id: crypto.randomUUID(), userId, text: fact, status, source, createdAt: this.now(), updatedAt: this.now() };
    this.facts.set(f.id, f); this.save(); return f;
  }
  propose(userId, utterance) { const m = String(utterance || "").match(PREF); if (!m) return null; try { return this.add(userId, m[0], { status: "pending", source: "inferred" }); } catch { return null; } }
  list(userId, status) { return [...this.facts.values()].filter(f => f.userId === userId && (!status || f.status === status)).sort((a, b) => b.createdAt - a.createdAt); }
  approve(userId, id) { const f = this.facts.get(id); if (!f || f.userId !== userId) return null; f.status = "approved"; f.updatedAt = this.now(); this.save(); return f; }
  edit(userId, id, text) { const f = this.facts.get(id); if (!f || f.userId !== userId) return null; const t = String(text || "").trim().slice(0, 300); if (t.length < 3) throw new Error("too short"); f.text = t; f.updatedAt = this.now(); this.save(); return f; }
  remove(userId, id) { const f = this.facts.get(id); if (!f || f.userId !== userId) return false; this.facts.delete(id); this.save(); return true; }
  clear(userId) { let n = 0; for (const [id, f] of this.facts) if (f.userId === userId) { this.facts.delete(id); n++; } if (n) this.save(); return n; }
  // contextual retrieval: approved facts ranked by token overlap with the question
  retrieve(userId, query, k = 4, extra = []) {
    const q = new Set(toks(query)); if (!q.size) return [];
    return this.list(userId, "approved").concat(extra).map(f => { const ft = toks(f.text); let hit = 0; for (const w of ft) if (q.has(w)) hit++; return { f, s: hit / Math.sqrt(ft.length || 1) }; }).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, k).map(x => x.f);
  }
}
module.exports = { MemoryStore };
