// Anonymous devices must prove ownership: register() hands out a random id + secret once; only sha256(secret) is stored.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const h = s => crypto.createHash("sha256").update(String(s)).digest("hex");
class DeviceStore {
  constructor({ file, max = 50000 } = {}) { this.file = file || path.join(process.env.DATA_DIR || path.join(__dirname, "..", "data"), "devices.json"); this.max = max; this.devices = new Map(); try { for (const d of JSON.parse(fs.readFileSync(this.file, "utf8"))) this.devices.set(d.id, d); } catch { /* none yet */ } }
  snapshot() { return [...this.devices.values()]; }
  restore(rows) { for (const d of rows) this.devices.set(d.id, d); }
  save() { if (this.onSave) try { this.onSave(); } catch { /* logged by adapter */ } try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = this.file + "." + process.pid + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(this.snapshot())); fs.renameSync(tmp, this.file); } catch (e) { console.error("device save failed:", e.message); } }
  register() { if (this.devices.size >= this.max) throw new Error("device registry full"); const id = crypto.randomBytes(16).toString("hex"), secret = crypto.randomBytes(32).toString("hex"); this.devices.set(id, { id, secretHash: h(secret), createdAt: Date.now() }); this.save(); return { deviceId: id, secret }; }
  verify(id, secret) { const d = this.devices.get(String(id || "")); if (!d || !secret) return false; const a = Buffer.from(h(secret)), b = Buffer.from(d.secretHash); return a.length === b.length && crypto.timingSafeEqual(a, b); }
}
module.exports = { DeviceStore };
