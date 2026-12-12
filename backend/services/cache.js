// Small in-memory answer cache for stateless, time-independent questions.
class AnswerCache {
  constructor({ max = 200, ttlMs = 10 * 60 * 1000 } = {}) {
    this.max = max; this.ttlMs = ttlMs; this.map = new Map();
  }
  key(parts) { return JSON.stringify(parts); }
  get(k) {
    const hit = this.map.get(k);
    if (!hit) return null;
    if (hit.exp < Date.now()) { this.map.delete(k); return null; }
    this.map.delete(k); this.map.set(k, hit); // LRU bump
    return hit.value;
  }
  set(k, value) {
    this.map.set(k, { value, exp: Date.now() + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  get size() { return this.map.size; }
}
module.exports = { AnswerCache };
